/* =========================================================
   SI T'ES SHOW — base de données des réservations (Upstash Redis)
   Accès par l'API REST d'Upstash : aucune dépendance npm.

   Variables d'environnement, ajoutées automatiquement par Vercel
   quand on connecte une base Upstash Redis au projet (onglet Storage) :
     KV_REST_API_URL / KV_REST_API_TOKEN
     (ou UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN)
   ========================================================= */

const env = (name) => process.env[name] || process.env[name.toLowerCase()] || '';

function credentials() {
  const url = env('KV_REST_API_URL') || env('UPSTASH_REDIS_REST_URL');
  const token = env('KV_REST_API_TOKEN') || env('UPSTASH_REDIS_REST_TOKEN');
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

const isConfigured = () => Boolean(credentials());

async function call(path, body) {
  const creds = credentials();
  if (!creds) throw new Error('Base de données non configurée');
  const res = await fetch(creds.url + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${creds.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(`Base de données ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
  return data;
}

/* Une commande : redis('GET', 'cle') → résultat */
async function redis(...command) {
  const data = await call('', command.map(String));
  if (data.error) throw new Error(`Base de données : ${data.error}`);
  return data.result;
}

/* Plusieurs commandes en un aller-retour : pipeline([['GET','a'], ['GET','b']]) → [ra, rb] */
async function pipeline(commands) {
  const data = await call('/pipeline', commands.map((c) => c.map(String)));
  return data.map((r) => {
    if (r.error) throw new Error(`Base de données : ${r.error}`);
    return r.result;
  });
}

/* Compteur d'essais partagé par toutes les instances serveur (contrairement
   à un compteur en mémoire, il survit aux redémarrages des fonctions).
   hit('cle', 10, 900) → { count, limited } ; peek → lecture seule. */
async function hit(key, max, windowSec) {
  // SET … NX EX crée le compteur avec sa durée de vie s'il n'existe pas ; INCR conserve cette durée
  const [, count] = await pipeline([['SET', 'limite:' + key, 0, 'NX', 'EX', windowSec], ['INCR', 'limite:' + key]]);
  return { count: Number(count), limited: Number(count) > max };
}
async function peek(key, max) {
  const count = Number(await redis('GET', 'limite:' + key)) || 0;
  return { count, limited: count >= max };
}
const clear = (key) => redis('DEL', 'limite:' + key);

module.exports = { redis, pipeline, isConfigured, limits: { hit, peek, clear } };
