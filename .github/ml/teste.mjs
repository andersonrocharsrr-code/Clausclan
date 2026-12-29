// Teste da API do Mercado Livre. Nunca escreve a chave nem o token: só status, nomes e preços públicos.
const { ML_CLIENT_ID: id, ML_CLIENT_SECRET: seg } = process.env, U = 'https://api.mercadolibre.com';
const diz = (t, s) => console.log(`::notice title=${t}::${String(s).replace(/%/g, '%25').replace(/\r?\n/g, '%0A').slice(0, 3500)}`);
if (!id || !seg) { diz('chaves', `ID ${id ? 'ok' : 'FALTA'}, SECRET ${seg ? 'ok' : 'FALTA'}`); process.exit(0); }
const r = await fetch(U + '/oauth/token', { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id.trim(), client_secret: seg.trim() }) });
const t = await r.json().catch(() => ({}));
if (!t.access_token) { diz('token', `HTTP ${r.status} ${t.error || ''} ${t.message || ''}`); process.exit(0); }
console.log('::add-mask::' + t.access_token);
diz('token', `ok, vale ${t.expires_in}s, escopo ${t.scope}`);
const pega = async (c) => { const x = await fetch(U + c, { headers: { authorization: 'Bearer ' + t.access_token, accept: 'application/json' } }); return [x.status, await x.json().catch(() => ({}))]; };
const erro = (j) => [j.error, j.message, j.code].filter(Boolean).join(' | ');
{ const [s, j] = await pega('/sites/MLB/search?q=geladeira&limit=5'); diz('busca comum', `HTTP ${s} ${erro(j)} ${(j.results || []).map((p) => p.title + ' ' + p.price).join('\n')}`); }
for (const q of ['geladeira frost free', 'smart tv 50', 'galaxy a15']) {
  const [s, j] = await pega(`/products/search?status=active&site_id=MLB&limit=6&q=${encodeURIComponent(q)}`), l = [];
  for (const p of (j.results || []).slice(0, 6)) {
    const [a, d] = await pega('/products/' + p.id), [b, i] = await pega(`/products/${p.id}/items`);
    const v = (i.results || []).map((x) => x.price).sort((x, y) => x - y);
    l.push(`${p.id} ${p.name.slice(0, 60)} | produto ${a} vencedor ${d.buy_box_winner?.price ?? '-'} link ${d.permalink ? 'sim' : 'não'} foto ${d.pictures?.length || 0} | ofertas ${b} ${v.length} de ${v[0] ?? '-'} a ${v.at(-1) ?? '-'} ${erro(i)}`);
  }
  diz('catálogo ' + q, `HTTP ${s} ${erro(j)} total ${j.paging?.total}\n${l.join('\n')}`);
}

// Outros caminhos documentados: algum traz preço?
{
  const [s, me] = await pega('/users/me'); diz('dono do token', `HTTP ${s} site ${me.site_id} ${erro(me)}`);
  const ids = [];
  for (const q of ['iphone 15 128gb', 'air fryer mondial', 'notebook lenovo', 'playstation 5']) { const [, j] = await pega(`/products/search?status=active&site_id=MLB&limit=10&q=${encodeURIComponent(q)}`); ids.push(...(j.results || []).map((p) => p.id)); }
  const r = await Promise.all(ids.map((i) => pega('/products/' + i)));
  const com = r.filter(([, d]) => d.buy_box_winner);
  diz('vencedor em 40 produtos', `${com.length} de ${r.length} com preço; campos: ${Object.keys(r[0]?.[1] || {}).join(',')}\n${com.slice(0, 5).map(([, d]) => d.name + ' ' + d.buy_box_winner.price).join('\n')}`);
  const [h, hl] = await pega('/highlights/MLB/category/MLB1055'), c = hl.content || [];
  diz('mais vendidos', `HTTP ${h} ${erro(hl)} ${c.length} ${c.slice(0, 6).map((x) => x.type + ' ' + x.id).join(', ')}`);
  const out = [], it = c.find((x) => x.type === 'ITEM')?.id, pr = c.find((x) => x.type === 'PRODUCT')?.id;
  for (const u of [it && `/items/${it}`, it && `/items/${it}/sale_price`, it && `/items/${it}/prices`, pr && `/products/${pr}`, pr && `/products/${pr}/items`].filter(Boolean)) { const [a, d] = await pega(u); out.push(`${u} HTTP ${a} preço ${d.price ?? d.amount ?? d.buy_box_winner?.price ?? '-'} ${erro(d)}`); }
  diz('itens dos mais vendidos', out.join('\n') || 'nada');
}
