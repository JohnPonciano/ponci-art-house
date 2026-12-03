// Fotos sem repetir: com <SP>/kit-img/pool.json ({"u-sala": ["n3-casa-0", ...], ...}), cada pedido de uma foto "u-*"
// recebe uma foto ainda não usada do mesmo tema; as usadas ficam em pool-used.json (vale entre scripts e rodadas).
// Sem pool.json, devolve a foto pedida, como antes.
const fs = require('fs');
module.exports = (I) => {
  const pf = I + '/pool.json', uf = I + '/pool-used.json';
  let pool = null, used = [];
  try { pool = JSON.parse(fs.readFileSync(pf, 'utf8')); } catch {}
  try { used = JSON.parse(fs.readFileSync(uf, 'utf8')); } catch {}
  const pick = (n) => {
    const list = pool && pool[n];
    if (!list) return n;
    const free = list.find((x) => !used.includes(x));
    if (!free) { console.warn('pool esgotado para', n); return list[0]; }
    used.push(free); fs.writeFileSync(uf, JSON.stringify(used, null, 1));
    return free;
  };
  return (n) => 'file://' + I + '/' + pick(n) + '.jpg';
};
