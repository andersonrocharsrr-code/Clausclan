/* Fechamento de Caixa — faz as contas da folha de caixa e lê notas/folhas pela foto (IA Claude). */
import Anthropic from './vendor/anthropic.js';
import { desenharCaixa } from './folha.js?v=12';
import { lerNotaGratis, lerFolhaGratis, lerPepinoGratis, semanaDe, ultimaLeitura } from './leitor.js?v=21';

const KEY_ATUAL = 'caixa.atual';
const KEY_SALVOS = 'caixa.salvos';
const KEY_API = 'caixa.apiKey';
const KEY_MODO = 'caixa.modoLeitura';
const KEY_REL = 'caixa.relatorio'; // placa, modelo, locadora, km e supervisor: valem para todas as semanas
// Como ler as fotos: 'gratis' (no celular, sem custo, só texto impresso) ou IA Claude (paga, lê letra de mão).
const MODOS = {
  gratis: { nome: 'Gratuita (no celular)' },
  economica: { nome: 'IA econômica', modelo: 'claude-haiku-5-5' },
  precisa: { nome: 'IA mais precisa', modelo: 'claude-opus-5-5' },
};
const modoLeitura = () => 'gratis'; // só a leitura gratuita, no celular (as opções de IA saíram)

/* ---------- utilidades ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 10);
const brl = (n) => (Number(n) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const R$ = (n) => 'R$ ' + brl(n);
const arred = (n) => Math.round((Number(n) || 0) * 100) / 100;
// Data de hoje no horário do celular (no Acre, depois das 19h o UTC já é o dia seguinte).
// Natal: de novembro até 6 de janeiro aparece a faixa de boas festas, a 🎄 no título e o gorro no ícone.
// As cores do app não mudam. No dia 7 de janeiro some tudo sozinho.
(() => {
  const d = new Date();
  if (!(d.getMonth() >= 10 || (d.getMonth() === 0 && d.getDate() <= 6))) return;
  document.querySelectorAll('[data-natal]').forEach((el) => { el.hidden = false; });
  const ic = document.getElementById('iconeTopo');
  if (ic) ic.src = 'icon-natal.svg';
})();
// Dia em que entram os lançamentos novos: hoje, ou o dia escolhido à mão no Cabeçalho (vale só no dia em que
// foi mudado). Ex.: hoje é 17, muda a Data para 16 e lança as notas que ficaram para trás: entram no relatório
// do dia 16. Volta a Data para 17 e o que lançar depois entra no dia 17.
const diaLanc = () => (st?.dataManualEm === hoje() && /^\d{4}-\d{2}-\d{2}$/.test(st.data || '') && st.data <= hoje() ? st.data : hoje());
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const ls = {
  get(k, def) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast('Não deu para salvar neste aparelho.'); } },
};

// Aceita "1.329,75", "1329.75", "1329,75" e somas como "130+151,50".
function numero(txt) {
  if (typeof txt === 'number') return txt;
  const s = String(txt ?? '').replace(/[R$\s]/g, '');
  if (!s) return 0;
  return arred(s.split('+').reduce((t, p) => {
    let v = p;
    if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
    const n = parseFloat(v);
    return t + (isNaN(n) ? 0 : n);
  }, 0));
}

// Campos de dinheiro: começam em 0,00 e os números entram pela direita, já com ponto e vírgula
// (6 → 0,06 · 617 → 6,17 · 61700 → 617,00 · 1234567 → 12.345,67).
const SEL_DINHEIRO = '[data-money], #depValor, [data-parc="valorNota"], [data-parc="valor"], [data-parc="devolucao"], [data-rs="avistaValor"], [data-rs="devolValor"]';
const ehDinheiro = (el) => el?.tagName === 'INPUT' && !el.readOnly
  && (el.matches(SEL_DINHEIRO) || (el.dataset.k && ['valor', 'devolucao', 'valorNota', 'devendo'].includes(el.dataset.k)));
function mascaraDinheiro(el) {
  const digitos = el.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 13);
  el.value = brl(Number(digitos || '0') / 100);
  try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* alguns tipos não deixam */ }
}
// Roda antes dos outros "input" (fase de captura): quem lê o campo já recebe o valor formatado.
document.addEventListener('input', (e) => { if (ehDinheiro(e.target)) mascaraDinheiro(e.target); }, true);
document.addEventListener('focusin', (e) => {
  const el = e.target;
  if (!ehDinheiro(el)) return;
  el.setAttribute('inputmode', 'numeric');
  if (!el.value.trim()) el.value = '0,00';
  setTimeout(() => { try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* */ } }, 0);
}, true);
// Saiu do campo com 0,00: volta a ficar vazio (como antes).
document.addEventListener('focusout', (e) => { const el = e.target; if (ehDinheiro(el) && !numero(el.value)) el.value = ''; }, true);

function toast(msg) {
  const t = $('#toast');
  (document.querySelector('dialog[open]') || document.body).appendChild(t); // visível também com janela aberta
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), Math.max(3200, msg.length * 70));
}

/* ---------- estado ---------- */
const MONEY = ['foiCobrar', 'antecipados', 'valorPepinos', 'pepinoParcial',
  'vale', 'vale2', 'ajuda', 'salario', 'mecanica', 'despSupervisor', 'excedido', 'valorDeixado'];
// Despesas do vendedor (campo em branco vale 0, então o salário só entra quando é preenchido).
// Vale adiantado tem dois campos (dois vales na semana); os dois abatem do que falta depositar.
const DESPESAS = ['ajuda', 'vale', 'vale2', 'salario', 'mecanica', 'despSupervisor', 'excedido'];
const ONDE = { empresa: 'Depto. empresa espécie', banco: 'Depto. banco/TED/trans.', pix: 'Depto. Pix' };
const ONDE_CURTO = { empresa: 'Empresa', banco: 'Banco/TED', pix: 'Pix' };
const NOMES = { ajuda: 'Ajuda de custo', vale: 'Vale adiantado', vale2: 'Vale adiantado (2º)', salario: 'Salário', mecanica: 'Mecânica',
  despSupervisor: 'Despesas supervisor', excedido: 'Excedido da despesa' };
// Campos das listas que são dinheiro.
const K_DINHEIRO = ['valor', 'devolucao', 'antecipado', 'valorNota', 'devendo'];
const LISTAS = {
  // Da nota o caixa só precisa do valor recebido (e da faixa, que é a lista onde ela está); o nome ajuda a achar a nota.
  // Devolução: o "TOTAL DE DEVOLUCOES" da nota (lido da foto ou digitado), para as notas em branco.
  // Antecipado: o que a cliente já tinha pago antes (sai das notas em branco junto com o recebido).
  notas25: [['cliente', 'Cliente'], ['valor', 'Valor recebido'], ['devolucao', 'Devolução'], ['antecipado', 'Antecipado']],
  notas4050: [['cliente', 'Cliente'], ['valor', 'Valor recebido'], ['devolucao', 'Devolução'], ['antecipado', 'Antecipado']],
  extras: [['numero', 'Nº'], ['vendedora', 'Vendedora/cliente'], ['cidade', 'Cidade'], ['valor', 'Valor']],
  pila: [['tipo', 'Despesa'], ['data', 'Dia', 'date'], ['valor', 'Valor']],
  depositos: [['data', 'Data', 'date'], ['onde', 'Onde', 'select'], ['valor', 'Valor']],
  outros: [['desc', 'Descrição'], ['valor', 'Valor']],
  // Cada nota antecipada com o nome; o total vai para "Antecipados".
  antecipadas: [['cliente', 'Nome'], ['valor', 'Valor']],
  // Cada pepino parcial com o nome; o total vai para "Pepino parcial".
  // Pepino parcial (aba Relatório): a nota, o que recebeu, o que devolveu e o que ficou devendo, juntos.
  // (o que ficou devendo é calculado e aparece discreto no canto da linha)
  parciais: [['dia', 'Dia', 'date'], ['valorNota', 'Valor da nota'], ['valor', 'Recebido'], ['devolucao', 'Devolução']],
  // Notas feitas (vendas) de cada dia: Ab (abertura) + Rp (reposição) = notas do dia; a soma dos valores é o
  // "Valor deixado" e a das notas, as "Notas deixadas".
  // Cada linha é a nota de uma cliente: Ab (abertura) ou Rp (reposição) e o valor.
  feitas: [['cliente', 'Cliente'], ['data', 'Dia', 'date'], ['tipo', 'Nota', 'tipo'], ['valor', 'Valor']],
  obs: [['desc', 'Descrição'], ['valor', 'Valor']],
};

function novo() {
  const ultimo = ls.get(KEY_SALVOS, [])[0];
  return {
    id: uid(),
    cidade: ultimo?.cidade || '', nome: ultimo?.nome || '',
    data: hoje(), semana: '',
    foiCobrar: 0, qtNotas: '', qtNotasDeixadas: '', pinos: '',
    antecipados: 0, valorPepinos: 0, pepinoParcial: 0,
    notas25: [], notas4050: [], extras: [], pila: [], outros: [], obs: [], depositos: [], antecipadas: [], parciais: [], feitas: [], devendo: [],
    vale: 0, vale2: 0, ajuda: 0, salario: 0, mecanica: 0, despSupervisor: 0, excedido: 0,
    valorDeixado: 0, assinatura: ultimo?.assinatura || '',
    // Relatório diário: o que só o vendedor sabe (da semana e de cada dia) e os acumulados de cada dia.
    rel: {}, relDia: {},
  };
}

const soma = (lista) => arred(lista.reduce((t, i) => t + (Number(i.valor) || 0), 0));
// Nota que veio de um pepino parcial: o que a cliente já tinha pago no parcial (recebido no dia do parcial).
const somaNotas = (lista) => arred(soma(lista) + lista.reduce((t, n) => t + numero(n.parcialPago), 0));

// Fechamentos salvos antes de existirem campos novos ganham os valores padrão.
function normalizar(s) {
  const n = { ...novo(), ...s };
  // Na Pila, "Salário" passou a se chamar "Semanal".
  (n.pila || []).forEach((o) => { if (/^sal[aá]rio$/i.test((o.tipo || '').trim())) o.tipo = 'Semanal'; });
  if (!s.depositos) {
    // Versões antigas guardavam o depósito em campos soltos; viram depósitos lançados.
    [['empresa', s.depEspecie], ['banco', s.depBanco], ['pix', s.depPix]].forEach(([onde, v]) => {
      if (Number(v) > 0) n.depositos.push({ id: uid(), data: s.data || hoje(), onde, valor: arred(v) });
    });
  }
  delete n.depEspecie; delete n.depBanco; delete n.depPix; delete n.depTipo;
  // Antes antecipados, valor deixado e notas deixadas eram digitados como total; viram uma linha da lista.
  if (!s.antecipadas && Number(s.antecipados) > 0) n.antecipadas = [{ id: uid(), dia: s.data || hoje(), cliente: '', valor: arred(s.antecipados) }];
  if (!s.parciais && Number(s.pepinoParcial) > 0) n.parciais = [{ id: uid(), dia: s.data || hoje(), cliente: '', valor: arred(s.pepinoParcial) }];
  delete n.diario;
  // Ab e Rp eram digitados na aba Relatório; passam para a linha das notas feitas do mesmo dia.
  (n.feitas || []).forEach((f) => {
    const d = n.relDia?.[f.data];
    if (d && f.ab == null && f.rp == null) { f.ab = d.ab || ''; f.rp = d.rp || ''; }
  });
  // O "ficou devendo" era lançado à parte (antes ainda, digitado uma vez por dia): vira pepino parcial do mesmo dia.
  const devendoAntigo = s.devendo || Object.entries(n.relDia || {})
    .filter(([, d]) => numero(d.parcialQt) || numero(d.parcialValor))
    .map(([data, d]) => ({ data, qtd: d.parcialQt, valor: numero(d.parcialValor) }));
  devendoAntigo.forEach((d) => n.parciais.push({ id: uid(), dia: d.data, cliente: '', valor: 0, devolucao: 0,
    devendo: numero(d.valor), qtd: numero(d.qtd) > 1 ? String(numero(d.qtd)) : '' }));
  n.devendo = [];
  if (!s.feitas && (Number(s.valorDeixado) > 0 || numero(s.qtNotasDeixadas) > 0)) {
    n.feitas = [{ id: uid(), data: s.data || hoje(), qtd: String(s.qtNotasDeixadas || ''), valor: arred(s.valorDeixado) }];
  }
  // "Valor dos pepinos" voltou a ser digitado (depois do Nº de pinos); "outros pepinos" saiu.
  delete n.pepinosOutros;
  sincronizar(n);
  return n;
}

// Notas feitas numa linha: Ab + Rp (linhas antigas tinham só a quantidade).
const qtdFeita = (x) => (numero(x.ab) + numero(x.rp)) || numero(x.qtd);

// Antecipados, pepino parcial, valor deixado e notas deixadas saem das listas (a folha e o resumo continuam usando os totais).
function sincronizar(f = st) {
  f.antecipados = soma(f.antecipadas || []);
  f.pepinoParcial = soma(f.parciais || []);
  f.valorDeixado = soma(f.feitas || []);
  const qt = (f.feitas || []).reduce((t, x) => t + qtdFeita(x), 0);
  f.qtNotasDeixadas = qt ? String(qt) : '';
}

let depOndeEscolhido = false;
let st = normalizar(ls.get(KEY_ATUAL, null) || novo());

// Semana de pagamento = 1ª semana do mês (pela "Semana" da folha, ou pela data se a semana estiver em branco).
// A semana vem impressa na folha CAIXA (lida pela foto da folha em branco). Semana 1 = semana de pagamento.
// Sem a semana, o app não adivinha pela data: devolve null.
function semanaPagamento(s) {
  const sem = String(s.semana || '').replace(/\D/g, '');
  return sem ? sem === '1' : null;
}
// Onde costuma depositar: na semana de pagamento vai para a empresa, nas outras para o banco.
const tipoDeposito = (s) => (semanaPagamento(s) ? 'empresa' : 'banco');


function calcular(s = st) {
  const c = {};
  c.vPep5 = arred(s.foiCobrar * 0.05);
  c.notas25 = somaNotas(s.notas25);
  c.notas4050 = somaNotas(s.notas4050);
  c.extras = soma(s.extras);
  c.antecipados = soma(s.antecipadas || []);
  c.pepinoParcial = soma(s.parciais || []);
  c.valorPepinos = numero(s.valorPepinos);
  c.valorDeixado = soma(s.feitas || []);
  c.recebimento = arred(c.notas25 + c.notas4050 + c.antecipados + c.extras + c.pepinoParcial);
  c.despVendedor = arred(DESPESAS.reduce((t, k) => t + (Number(s[k]) || 0), 0));
  c.pila = soma(s.pila);
  c.outros = soma(s.outros);
  c.obs = soma(s.obs);
  c.despesas = arred(c.despVendedor + c.pila + c.outros + c.obs);
  // O que sobra depois das despesas tem que ser depositado; os depósitos lançados vão abatendo.
  c.aDepositar = arred(c.recebimento - c.despesas);
  c.depositado = soma(s.depositos);
  c.falta = arred(c.aDepositar - c.depositado);
  const porOnde = (o) => soma(s.depositos.filter((d) => d.onde === o));
  c.depEspecie = porOnde('empresa');
  c.depBanco = porOnde('banco');
  c.depPix = porOnde('pix');
  return c;
}

function salvarAtual() { sincronizar(); ls.set(KEY_ATUAL, st); }

/* ---------- tela ---------- */
// A bolinha das notificações (☰) acompanha os lançamentos; só depois que a parte de notificações carregou.
var avisosProntos = false; // eslint-disable-line no-var
/* ---------- média do salário ----------
   Rota fechada (Rio Branco: 25 notas e R$ 22.000,00) → 15% do valor recebido; rota aberta → 13%.
   Inadimplência = valor dos pepinos ÷ foi cobrar. Passou de 5% → os 15% caem para 13%; se ela pagar antes do
   pagamento e voltar a ficar em até 5%, volta para 15% ("Comissão voltou para 15%"). Só os vales saem.
   Bônus de R$ 200,00: quando o vendido chega a 60% do "Foi cobrar". Vendido = Notas 25% com os 25% da cliente
   de volta (750 recebidos = 1.000) + Notas 40% e 50% pelo recebido (já vem bruto). A comissão não muda. */
const BONUS = { valor: 200, pct: 60 };
const ROTA_FECHADA = { capital: { notas: 25, valor: 22000, nome: 'Rio Branco' }, municipio: { notas: 30, valor: 32000, nome: 'Município' } };
const ehCapital = (cidade) => /rio\s*branco/i.test(String(cidade || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
function calcularSalario(semGravar = false) {
  const c = calcular();
  const pep = pepinosDaSemana();
  const cobrar = Number(st.foiCobrar) || 0;
  const inad = cobrar ? (pep.valor / cobrar) * 100 : 0;
  const regra = ROTA_FECHADA[ehCapital(st.cidade) ? 'capital' : 'municipio'];
  const rotaAuto = (Number(soDigitos(st.qtNotas)) >= regra.notas && cobrar >= regra.valor) ? 'fechada' : 'aberta';
  const rota = st.rota || rotaAuto;
  const passou = inad > 5;
  const taxaAuto = rota === 'fechada' && !passou ? 15 : 13;
  const taxa = st.taxaManual === 15 || st.taxaManual === 13 ? st.taxaManual : taxaAuto; // marcada no salvamento (☰)
  if (!semGravar && rota === 'fechada' && passou && !st.caiuInad) { st.caiuInad = true; ls.set(KEY_ATUAL, st); } // guarda na hora
  const voltou = taxa === 15 && (!!st.caiuInad || taxaAuto === 13);
  const comissao = arred(c.recebimento * taxa / 100);
  const vale1 = numero(st.vale), vale2 = numero(st.vale2);
  const vendido = arred(c.notas25 / 0.75 + c.notas4050);
  const metaBonus = arred(cobrar * BONUS.pct / 100);
  const bonus = cobrar > 0 && vendido >= metaBonus ? BONUS.valor : 0;
  return { recebido: c.recebimento, vendido, metaBonus, bonus, rota, rotaAuto, regra, taxaAuto, manual: taxa !== taxaAuto, inad, limite: arred(cobrar * 0.05), pepinos: pep.valor, passou, taxa, voltou,
    comissao, vale1, vale2, salario: arred(comissao + bonus - vale1 - vale2) };
}
const pct = (v) => `${v.toFixed(1).replace('.', ',')}%`;
// Fechamento salvo antes de existir a Média do salário: calcula a comissão (15% ou 13%) e o salário pelos números dele.
function comissaoDe(s) {
  if (s.comissao?.bonus != null) return s.comissao; // salvo antes do bônus: refaz a conta
  const atual = st;
  try {
    st = normalizar(structuredClone(s));
    const r = calcularSalario(true);
    return { taxa: r.taxa, voltou: r.voltou, rota: r.rota, inad: arred(r.inad), salario: r.salario,
      porInad: r.rota === 'fechada' && r.passou, recebido: r.recebido, bonus: r.bonus, vales: arred(r.vale1 + r.vale2) };
  } catch { return null; } finally { st = atual; }
}
function pintarSalario() {
  if (!$('#cardSalario')) return;
  const s = calcularSalario();
  // Fica guardado no fechamento, para a lista de salvos mostrar a comissão de cada semana.
  st.comissao = { taxa: s.taxa, voltou: s.voltou, rota: s.rota, inad: arred(s.inad), salario: s.salario,
    porInad: s.rota === 'fechada' && s.passou, recebido: s.recebido, bonus: s.bonus, vales: arred(s.vale1 + s.vale2) };
  const ok = licencaOk();
  $('#salTotal').textContent = ok ? R$(s.salario) : '—';
  $('#salTaxa').textContent = `${s.taxa}%`;
  $('#salTaxa').className = 'sal-taxa ' + (s.taxa === 15 ? 'sal-taxa--15' : 'sal-taxa--13');
  $('#salMotivo').textContent = s.manual ? `Comissão de ${s.taxa}% marcada no salvamento (☰).`
    : s.rota === 'aberta' ? 'Rota aberta: comissão de 13%.'
    : s.passou ? `Inadimplência passou de 5%: a comissão caiu para 13%.`
      : s.voltou ? 'A inadimplência voltou para até 5%: a comissão voltou para 15%.' : 'Rota fechada: comissão de 15%.';
  $$('[data-rota]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.rota === s.rota)));
  $('#salRotaDica').textContent = st.rota && st.rota !== s.rotaAuto ? `Marcado à mão (pelos números seria ${s.rotaAuto}).`
    : `Pelos números: ${soDigitos(st.qtNotas) || 0} notas e ${R$(st.foiCobrar)} · fechada em ${s.regra.nome}: ${s.regra.notas} notas e ${R$(s.regra.valor)}.`;
  $('#salInad').textContent = pct(s.inad);
  $('#salInad').className = s.passou ? 'neg' : '';
  $('#salBarra').style.width = `${Math.min(100, s.inad * 10)}%`; // a barra cheia = 10%; a marca do meio = 5%
  $('#salBarra').className = s.passou ? 'neg' : '';
  $('#salInadDica').textContent = `Pinos ${R$(s.pepinos)} · limite de 5%: ${R$(s.limite)}`;
  $('#salReceb').textContent = ok ? R$(s.recebido) : '—';
  $('#salComRot').textContent = `Comissão (${s.taxa}%)`;
  $('#salCom').textContent = ok ? R$(s.comissao) : '—';
  $('#salBonus').textContent = ok ? R$(s.bonus) : '—';
  $('#salBonus').className = s.bonus ? 'pos' : '';
  $('#salBonusDica').textContent = ok ? `Vendido ${R$(s.vendido)} · 60% do foi cobrar: ${R$(s.metaBonus)}${
    s.bonus ? ' · bônus garantido ✓' : s.metaBonus ? ` · faltam ${R$(arred(s.metaBonus - s.vendido))}` : ''}` : '';
  $('#salVale1').textContent = R$(s.vale1);
  $('#salVale2').textContent = R$(s.vale2);
  $('#salFinal').textContent = ok ? R$(s.salario) : '—';
}
$$('[data-rota]').forEach((b) => b.addEventListener('click', () => {
  st.rota = b.dataset.rota;
  salvarAtual(); pintarTotais();
}));
function pintarTotais() {
  sincronizar();
  if (avisosProntos) { pintarSino(); agendarDepois(); }
  const c = calcular();
  const liberado = licencaOk();
  pintarSalario();
  $$('[data-c]').forEach((el) => {
    const v = c[el.dataset.c];
    el.textContent = liberado ? R$(v) : '—';
    if (el.dataset.c === 'falta') {
      el.classList.toggle('neg', v !== 0);
      el.classList.toggle('pos', v === 0 && c.aDepositar > 0);
    }
  });
  // Quanto foi em cada tipo de depósito (é o que vai em cada campo da folha).
  const tipos = [['empresa', c.depEspecie], ['banco', c.depBanco], ['pix', c.depPix]].filter(([, v]) => v > 0);
  $('#depPorTipo').hidden = !tipos.length;
  $('#depPorTipo').innerHTML = tipos.map(([o, v]) => `<div><span>${ONDE[o]}</span><b>${liberado ? R$(v) : '—'}</b></div>`).join('');
  $$('[data-status]').forEach((el) => {
    el.textContent = !liberado ? '🔒 Licença vencida: os cálculos estão travados.' : c.aDepositar < 0 ? `As despesas passaram o recebimento em ${R$(-c.aDepositar)}`
      : c.falta > 0 ? `Falta depositar ${R$(c.falta)}`
        : c.falta < 0 ? `Depositou ${R$(-c.falta)} a mais`
          : c.aDepositar > 0 ? '✓ Tudo depositado' : '';
    el.className = 'status ' + (c.falta === 0 && c.aDepositar > 0 ? 'pos' : 'neg');
  });
  // Sugere onde depositar pela semana, até o vendedor escolher.
  if (!depOndeEscolhido) $$('input[name="depOnde"]').forEach((r) => { r.checked = r.value === tipoDeposito(st); });
  const pag = semanaPagamento(st);
  $('#depDica').textContent = pag === null
    ? 'Semana não identificada: tire a foto da folha em branco (aba Recebimento) ou preencha a Semana.'
    : pag ? `Semana ${st.semana}: semana de pagamento, normalmente o depósito é na empresa.`
      : `Semana ${st.semana}: normalmente o depósito é no banco/transferência.`;
  const d = st.data ? new Date(st.data + 'T12:00').toLocaleDateString('pt-BR') : '';
  // A data fica sempre inteira; se faltar espaço, quem encurta é o nome/cidade.
  const quem = [st.nome, st.cidade].filter(Boolean).join(' · ');
  $('#subtitulo').innerHTML = quem || d ? `<span class="sub__quem">${esc(quem)}</span>${d ? `<span class="sub__data">${quem ? ' · ' : ''}${esc(d)}</span>` : ''}`
    : 'Novo fechamento';
  $('#feitasTotal').textContent = st.feitas.length && liberado ? `Total da semana: ${numero(st.qtNotasDeixadas)} nota(s) · ${R$(c.valorDeixado)}` : '';
  pintarRelatorio();
}

// Aviso quando a Data do Cabeçalho foi mudada para um dia anterior: os lançamentos novos vão para aquele dia.
function pintarDiaLanc() {
  const el = $('#diaLancAviso');
  if (!el) return;
  const d = diaLanc();
  el.hidden = d === hoje();
  if (!el.hidden) el.innerHTML = `📅 Lançando no dia <b>${fmtDia(d)}</b>: as notas que você lançar agora entram no relatório do dia ${fmtDia(d)}. `
    + `Para lançar as de hoje, volte a Data para ${fmtDia(hoje())}.`;
}
function pintarCampos() {
  pintarDiaLanc();
  $$('[data-f]').forEach((el) => {
    const k = el.dataset.f;
    el.value = MONEY.includes(k) ? (st[k] ? brl(st[k]) : '') : (st[k] ?? '');
  });
  travarValorPepinos();
}
// Valor dos pepinos só abre para digitar depois que o Nº de pinos foi preenchido.
function travarValorPepinos() {
  const v = $('[data-f="valorPepinos"]');
  if (!v) return;
  const tem = !!String(st.pinos ?? '').trim();
  v.disabled = !tem;
  v.placeholder = tem ? '0,00' : 'Preencha o Nº de pinos';
}

// Os lançamentos ficam recolhidos para a tela ficar limpa: "Ver lançamentos" abre a lista.
const listasAbertas = new Set();
function botaoVer(nome, box) {
  let b = box.previousElementSibling;
  if (!b?.classList.contains('ver-lanc')) {
    b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn--ghost ver-lanc';
    b.addEventListener('click', () => {
      if (listasAbertas.has(nome)) listasAbertas.delete(nome); else listasAbertas.add(nome);
      pintarLista(nome);
    });
    box.before(b);
  }
  return b;
}
function abrirLista(nome) { listasAbertas.add(nome); }
// Lista comprida (mais de 3): um "Recolher" discreto no fim, para não ter que subir até o "Esconder".
function botaoRecolher(nome, box) {
  let b = box.nextElementSibling;
  if (!b?.classList.contains('recolher-lanc')) {
    b = document.createElement('button');
    b.type = 'button';
    b.className = 'recolher-lanc';
    b.textContent = '▴ Recolher';
    b.addEventListener('click', () => {
      listasAbertas.delete(nome);
      pintarLista(nome);
      mostrarNoMeio(box.closest('.card') || box.previousElementSibling);
    });
    box.after(b);
  }
  return b;
}

function atualizarVer(nome) {
  const box = $(`[data-lista="${nome}"]`);
  const n = st[nome].length;
  const aberta = listasAbertas.has(nome) || !!rascunhos[nome];
  const conferir = st[nome].filter((x) => x.conferir).length;
  const ver = botaoVer(nome, box);
  ver.hidden = !n;
  ver.setAttribute('aria-expanded', String(aberta));
  ver.textContent = (aberta ? `▴ Esconder lançamentos (${n})` : `▾ Ver lançamentos (${n})`)
    + (conferir ? ` · ⚠ ${conferir} para conferir` : '');
  box.hidden = !aberta || !n;
  botaoRecolher(nome, box).hidden = box.hidden || n <= 3 || !!rascunhos[nome];
}

// Lançamentos ficam travados: só mudam com "Editar" → "✓ Lançar". Sair da linha sem lançar desfaz o que foi digitado.
// Linha nova (+ Digitar) é um rascunho: só entra nas contas quando é lançada.
const rascunhos = {};
// Notas feitas e notas antecipadas editadas em outro dia: o que foi acrescentado vira um acréscimo daquele dia
// (o antigo não muda de dia). Ex.: antecipado de 100 ontem + 50 hoje na mesma nota → os 50 entram no recebido de hoje.
const fmtDia = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
function aplicarEdicao(nome, item, novo) {
  if (nome === 'feitas' && item.data && novo.data === item.data && item.data !== diaLanc()) {
    const d = { ab: numero(novo.ab) - numero(item.ab), rp: numero(novo.rp) - numero(item.rp), valor: arred(numero(novo.valor) - numero(item.valor)) };
    if (d.ab || d.rp || d.valor) (item.acrescimos ||= []).push({ data: diaLanc(), ...d });
  }
  if (nome === 'antecipadas' && item.dia && novo.dia === item.dia && item.dia !== diaLanc()) {
    const valor = arred(numero(novo.valor) - numero(item.valor));
    if (valor) (item.acrescimos ||= []).push({ data: diaLanc(), valor });
  }
  // Pepino parcial que recebeu mais uma parte: devia 300, hoje deu mais 100 → edita e põe o total recebido;
  // só os 100 entram no recebido de hoje (o que ela deu antes fica no dia em que foi lançado).
  if (nome === 'parciais' && item.dia && novo.dia === item.dia && item.dia !== diaLanc()) {
    const valor = arred(numero(novo.valor) - numero(item.valor));
    if (valor > 0) {
      if (!item.pagamentos?.length) item.pagamentos = [{ data: item.dia, valor: arred(numero(item.valor)) }];
      item.pagamentos.push({ data: diaLanc(), valor });
      (item.acrescimos ||= []).push({ data: diaLanc(), valor }); // só para mostrar na linha
    }
  }
  // Pepino extra pago em partes: ontem 200, hoje edita e põe o total 482 → os 282 entram só no relatório de hoje.
  if (nome === 'extras' && item.dia && novo.dia === item.dia && item.dia !== diaLanc()) {
    const valor = arred(numero(novo.valor) - numero(item.valor));
    if (valor > 0) {
      if (!item.pagamentos?.length) item.pagamentos = [{ data: item.dia, valor: arred(numero(item.valor)) }];
      item.pagamentos.push({ data: diaLanc(), valor });
      (item.acrescimos ||= []).push({ data: diaLanc(), valor }); // só para mostrar na linha
    }
  }
  Object.assign(item, novo);
}

function linhaLista(nome, item, modo) { // modo: 'travada' | 'editando' | 'rascunho'
  const cols = LISTAS[nome];
  const edita = modo !== 'travada';
  const rasc = { ...item };
  const row = document.createElement('div');
  row.className = 'item' + (item.conferir ? ' item--conferir' : '') + (cols.length === 2 ? ' item--2' : '') + (nome.startsWith('notas') ? ' item--nota' : '')
    + (nome === 'depositos' ? ' item--dep' : '') + (nome === 'feitas' ? ' item--feitas' : '') + (nome === 'parciais' ? ' item--parcial' : '') + (nome === 'pila' ? ' item--pila' : '')
    + (edita ? ' item--editando' : ' item--travada');
  const acr = (item.acrescimos || []).map((a) => `+ ${fmtDia(a.data)}: ${[a.ab ? `${a.ab} Ab` : '', a.rp ? `${a.rp} Rp` : '', a.valor ? R$(a.valor) : ''].filter(Boolean).join(' · ')}`);
  // Ab/Rp: no rascunho escolhe; depois de lançada a nota mostra só "1 Ab" (ou "1 Rp") e não muda mais.
  const tipoTxt = (x) => (x.tipo ? `1 ${x.tipo === 'rp' ? 'Rp' : 'Ab'}`
    : [numero(x.ab) ? `${numero(x.ab)} Ab` : '', numero(x.rp) ? `${numero(x.rp)} Rp` : ''].filter(Boolean).join(' · ') || (x.qtd ? `${x.qtd} nota(s)` : '—'));
  const campoTipo = (k) => (modo === 'rascunho'
    ? `<span class="tipo-sel" role="radiogroup">${['ab', 'rp'].map((t) => `<label class="tipo-op"><input type="radio" name="tipo-${item.id}" data-k="${k}" value="${t}" ${item.tipo === t ? 'checked' : ''}><span>${t === 'ab' ? 'Ab' : 'Rp'}</span></label>`).join('')}</span>`
    : `<span class="item__tipoTxt">${tipoTxt(item)}</span>`);
  row.innerHTML = cols.map(([k, rot, tipo]) => tipo === 'tipo' ? `<div class="item__${k}"><span class="item__rot">${rot}</span>${campoTipo(k)}</div>` : `
    <label class="item__${k}">${rot}
      ${tipo === 'select'
        ? `<select data-k="${k}" ${edita ? '' : 'disabled'}>${Object.entries(ONDE_CURTO).map(([v, t]) => `<option value="${v}" ${item[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`
        : `<input data-k="${k}" enterkeyhint="done" ${edita ? '' : 'readonly tabindex="-1"'} ${tipo === 'date' ? 'type="date"' : ''} ${K_DINHEIRO.includes(k) ? 'inputmode="decimal"' : ['qtd', 'ab', 'rp'].includes(k) ? 'inputmode="numeric"' : ''} ${k === 'devolucao' || k === 'antecipado' ? 'placeholder="0,00"' : ''} value="${esc(K_DINHEIRO.includes(k) ? (item[k] ? brl(item[k]) : '') : item[k] || '')}">`}
    </label>`).join('') +
    (modo === 'rascunho' ? '' : `<button class="item__del" aria-label="Apagar" title="Apagar">✕</button>`) +
    (modo === 'travada' ? `<button type="button" class="item__editar">Editar</button>` : '') +
    (edita ? `<div class="item__acoes"><button type="button" class="btn btn--primary item__ok">✓ Lançar</button>
      <button type="button" class="btn btn--ghost item__cancelar">${modo === 'rascunho' ? 'Descartar' : 'Cancelar'}</button></div>` : '') +
    (nome.startsWith('notas') && modo === 'travada' ? `<div class="item__extra">${item.faixa ? `<span class="tag">${esc(item.faixa)}%</span>` : ''}
      <button class="item__mover">↕ Mover para ${nome === 'notas25' ? '40% e 50%' : '25%'}</button></div>` : '') +
    (nome === 'parciais' ? `<span class="item__devendo">ficou devendo ${R$(item.devendo)}</span>` : '') +
    (nome === 'parciais' && modo === 'travada' ? `<div class="item__moverParc"><button type="button" class="item__moverAbrir">↕ Mover</button>
      <span class="mover-ops" hidden><button type="button" class="mover-op" data-para="notas25">25%</button><button type="button" class="mover-op" data-para="notas4050">40%</button></span></div>` : '') +
    (item.parcialPago ? `<p class="item__acr">Pago antes no parcial (${fmtDia(item.parcialDia)}): ${R$(item.parcialPago)}</p>` : '') +
    (acr.length ? `<p class="item__acr">Lançado em ${fmtDia(item.data || item.dia)} · ${acr.join(' · ')}</p>` : '') +
    (edita && (nome === 'feitas' || nome === 'antecipadas') && modo === 'editando' && (item.data || item.dia) && (item.data || item.dia) !== diaLanc()
      ? `<p class="item__dica">O valor que você acrescentar entra no relatório do dia ${fmtDia(diaLanc())}.</p>` : '') +
    (edita && nome === 'parciais' && modo === 'editando' && item.dia && item.dia !== diaLanc()
      ? `<p class="item__dica">Ela deu mais uma parte? Em Recebido coloque o <b>total</b> que ela já pagou: só a diferença entra no recebido do dia ${fmtDia(diaLanc())}.</p>` : '') +
    (edita && nome === 'extras' && modo === 'editando' && item.dia && item.dia !== diaLanc()
      ? `<p class="item__dica">Pagou mais uma parte? Coloque o <b>total</b> que ela já pagou: só a diferença entra no relatório do dia ${fmtDia(diaLanc())}.</p>` : '') +
    (item.nota ? `<p class="item__nota">⚠ ${esc(item.nota)}</p>` : '');

  // Antecipado: só aparece quando a bolinha "Antecipado" é marcada (ou se a nota já tem antecipado).
  const labAntec = row.querySelector('.item__antecipado');
  if (labAntec) {
    if (!edita) { if (!numero(item.antecipado)) labAntec.remove(); } else {
      const tem = !!numero(item.antecipado);
      const tog = document.createElement('label');
      tog.className = 'item__antecTog';
      tog.innerHTML = `<input type="checkbox" ${tem ? 'checked' : ''}><span>Antecipado</span>`;
      labAntec.before(tog);
      labAntec.hidden = !tem;
      tog.querySelector('input').addEventListener('change', (e) => {
        labAntec.hidden = !e.target.checked;
        if (!e.target.checked) { rasc.antecipado = 0; labAntec.querySelector('input').value = ''; }
      });
    }
  }
  const sair = () => pintarLista(nome);
  if (modo === 'travada') {
    row.querySelector('.item__editar').addEventListener('click', () => {
      const nova = linhaLista(nome, item, 'editando');
      row.replaceWith(nova); // o teclado só abre quando a pessoa toca no campo que quer mudar
    });
  } else {
    row.addEventListener('input', (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      rasc[k] = K_DINHEIRO.includes(k) ? numero(e.target.value) : e.target.value;
      if (k === 'tipo') { rasc.ab = rasc.tipo === 'ab' ? 1 : 0; rasc.rp = rasc.tipo === 'rp' ? 1 : 0; }
      if (nome === 'parciais' && rasc.valorNota) {
        rasc.devendo = devendoCalculado(rasc);
        row.querySelector('.item__devendo').textContent = `ficou devendo ${R$(rasc.devendo)}`;
      }
    });
    row.addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (k && K_DINHEIRO.includes(k)) e.target.value = rasc[k] ? brl(rasc[k]) : '';
    });
    const lancar = async () => {
      if (nome === 'feitas' && modo === 'rascunho' && !rasc.tipo) { toast('Escolha Ab ou Rp.'); return; }
      // Gasto do Pila: a foto do recibo é obrigatória (fica no aparelho, como o comprovante do depósito).
      if (nome === 'pila' && modo === 'rascunho') {
        if (/^refei/i.test(rasc.tipo || '')) { toast('Escolha Almoço ou Janta.'); return; }
        if (!rasc._foto) { toast('Tire a foto do recibo (📷 Câmera ou 🖼 Galeria).'); return; }
        const id = uid();
        try { await fotoSalvar(id, rasc._foto); } catch { toast('Não deu para guardar a foto. Tente de novo.'); return; }
        rasc.fotoId = id;
        delete rasc._foto;
      }
      document.activeElement?.blur();
      rasc.conferir = false;
      if (modo === 'rascunho') { st[nome].push(rasc); delete rascunhos[nome]; } else aplicarEdicao(nome, item, rasc);
      salvarAtual(); pintarLista(nome); pintarTotais();
      toast(rasc.valor ? `Lançado: ${R$(rasc.valor)} ✓` : 'Lançado ✓');
      // Espera 1 s para a pessoa ver a nota lançada antes da pergunta aparecer.
      if (modo === 'rascunho' && nome.startsWith('notas')) setTimeout(() => perguntarNovaNota(rasc.cliente), 1000);
    };
    const acoes = row.querySelectorAll('.item__ok, .item__cancelar');
    // Sem isso, o toque no botão tira o foco do campo antes do clique.
    acoes.forEach((b) => b.addEventListener('pointerdown', (e) => e.preventDefault()));
    row.querySelector('.item__ok').addEventListener('click', lancar);
    row.querySelector('.item__cancelar').addEventListener('click', () => { if (modo === 'rascunho') delete rascunhos[nome]; sair(); });
    // Enter no último campo lança.
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lancar(); } });
    // Saiu da linha sem lançar: o que foi digitado some (a linha volta como estava).
    if (modo === 'editando') {
      row.addEventListener('focusout', () => setTimeout(() => {
        if (row.isConnected && !row.contains(document.activeElement)) sair();
      }, 150));
    }
  }
  // Depósito e Pila: ver o comprovante/recibo (ou anexar, nos antigos sem foto).
  if ((nome === 'depositos' || nome === 'pila') && modo === 'travada') {
    const doc = nome === 'pila' ? 'recibo' : 'comprovante';
    const f = document.createElement('div');
    f.className = 'item__comprov';
    f.innerHTML = item.fotoId ? `<button type="button" class="item__verFoto">📎 Ver ${doc}</button>`
      : `<label class="item__anexar">📷 Anexar ${doc}<input type="file" accept="image/*" hidden></label>`;
    row.append(f);
    f.querySelector('.item__verFoto')?.addEventListener('click', () => verComprovante(item, nome));
    f.querySelector('input')?.addEventListener('change', (e) => { const fl = e.target.files?.[0]; if (fl) anexarComprovante(item, fl, nome); });
  }
  // Refeição: escolher Almoço ou Janta (vira o nome da despesa).
  if (nome === 'pila' && modo === 'rascunho' && /^(refei|almo|janta)/i.test(rasc.tipo || '')) {
    const ref = document.createElement('div');
    ref.className = 'item__refeicao';
    ref.innerHTML = `<span class="item__rot">Refeição</span><span class="tipo-sel" role="radiogroup">${['Almoço', 'Janta'].map((t) =>
      `<label class="tipo-op"><input type="radio" name="ref-${item.id}" value="${t}" ${rasc.tipo === t ? 'checked' : ''}><span>${t}</span></label>`).join('')}</span>`;
    row.querySelector('.item__acoes').before(ref);
    ref.querySelectorAll('input').forEach((r) => r.addEventListener('change', () => {
      rasc.tipo = r.value; item.tipo = r.value;
      const campo = row.querySelector('[data-k="tipo"]');
      if (campo) campo.value = r.value;
    }));
  }
  // Gasto novo do Pila: escolher a foto do recibo antes de lançar.
  if (nome === 'pila' && modo === 'rascunho') {
    const f = document.createElement('div');
    f.className = 'item__recibo';
    f.innerHTML = `<span class="item__rot">Foto do recibo <small>(obrigatória)</small></span>
      <div class="item__reciboLinha">
        <img class="item__reciboImg" alt="Recibo" hidden>
        <label class="btn">📷 Câmera<input type="file" accept="image/*" capture="environment" hidden></label>
        <label class="btn btn--sec">🖼 Galeria<input type="file" accept="image/*" hidden></label>
      </div>`;
    row.querySelector('.item__acoes').before(f);
    const img = f.querySelector('img');
    const mostrar = () => { img.hidden = !rasc._foto; img.src = rasc._foto || ''; };
    mostrar();
    f.querySelectorAll('input').forEach((inp) => inp.addEventListener('change', async () => {
      const fl = inp.files?.[0];
      inp.value = '';
      if (!fl) return;
      try { rasc._foto = await fotoComprovante(fl); item._foto = rasc._foto; } catch { toast('Não deu para abrir a foto.'); }
      mostrar();
    }));
    img.addEventListener('click', () => { $('#fotoTitulo').textContent = 'Recibo'; $('#fotoImg').src = rasc._foto; $('#dlgFoto').showModal(); });
  }
  row.querySelector('.item__mover')?.addEventListener('click', () => {
    const outra = nome === 'notas25' ? 'notas4050' : 'notas25';
    st[nome].splice(st[nome].indexOf(item), 1);
    st[outra].push({ ...item, faixa: outra === 'notas25' ? '25' : (item.faixa === '50' ? '50' : '40') });
    salvarAtual(); pintarLista(nome); pintarLista(outra); pintarTotais();
  });
  // Parcial que a cliente terminou de pagar: vira nota paga de 25% ou de 40% e 50% sem precisar apagar e lançar de novo.
  row.querySelector('.item__moverAbrir')?.addEventListener('click', (e) => {
    const ops = row.querySelector('.mover-ops');
    ops.hidden = !ops.hidden;
    e.currentTarget.textContent = ops.hidden ? '↕ Mover' : 'Mover para:';
  });
  row.querySelectorAll('.mover-op').forEach((b) => b.addEventListener('click', () => moverParcial(item, b.dataset.para)));
  row.querySelector('.item__del')?.addEventListener('click', async () => {
    if (!(await perguntarRemover(descreverItem(nome, item)))) return;
    const pos = st[nome].indexOf(item);
    if (pos < 0) return;
    st[nome].splice(pos, 1);
    salvarAtual(); pintarLista(nome); pintarTotais();
    oferecerDesfazer('Lançamento removido', () => {
      st[nome].splice(Math.min(pos, st[nome].length), 0, item);
      abrirLista(nome);
      salvarAtual(); pintarLista(nome); pintarTotais();
    });
  });
  return row;
}

// O que ela pagou agora (o que estava devendo) entra no recebido de hoje; o que já tinha pago no parcial
// continua no dia do parcial. A nota sai das notas em branco pelo valor dela, como antes.
function moverParcial(item, para) {
  if (!(numero(item.valorNota) > 0)) { toast('Edite o parcial e coloque o valor da nota antes de mover.'); return; }
  const pos = st.parciais.indexOf(item);
  if (pos < 0) return;
  const nota = { id: uid(), dia: diaLanc(), cliente: item.cliente || '', valor: arred(numero(item.devendo)),
    devolucao: numero(item.devolucao), parcialPago: arred(numero(item.valor)), parcialDia: item.dia,
    parcialPartes: partesParcial(item).map((p) => ({ ...p })),
    total: arred(numero(item.valorNota) - numero(item.devolucao)), deParcial: { ...item } };
  if (para === 'notas4050') nota.faixa = '40';
  st.parciais.splice(pos, 1);
  st[para].push(nota);
  abrirLista(para);
  salvarAtual(); pintarLista('parciais'); pintarLista(para); pintarTotais();
  oferecerDesfazer(`Movido para ${para === 'notas25' ? '25%' : '40%'} ✓`, () => {
    const i = st[para].indexOf(nota);
    if (i >= 0) st[para].splice(i, 1);
    st.parciais.splice(Math.min(pos, st.parciais.length), 0, item);
    salvarAtual(); pintarLista('parciais'); pintarLista(para); pintarTotais();
  });
}

function pintarLista(nome) {
  const box = $(`[data-lista="${nome}"]`);
  const n = st[nome].length + (rascunhos[nome] ? 1 : 0);
  const aberta = listasAbertas.has(nome) || !!rascunhos[nome];
  atualizarVer(nome);
  box.hidden = !aberta || !n;
  box.innerHTML = '';
  if (!n || !aberta) return;
  st[nome].forEach((item) => {
    const row = linhaLista(nome, item, 'travada');
    // Pepino parcial: o nome da cliente fica em cima, fora do quadrado (dentro já tem muita informação).
    if (nome === 'parciais' && item.cliente) {
      const bloco = document.createElement('div');
      bloco.className = 'parc-bloco';
      bloco.innerHTML = `<div class="parc-nome">👤 ${esc(item.cliente)}</div>`;
      bloco.appendChild(row);
      box.appendChild(bloco);
    } else box.appendChild(row);
  });
  if (rascunhos[nome]) box.appendChild(linhaLista(nome, rascunhos[nome], 'rascunho'));
}

// Remover um lançamento: pergunta antes e, depois, deixa desfazer por 3 segundos.
const NOME_LISTA = { notas25: 'Nota 25%', notas4050: 'Nota 40% e 50%', extras: 'Pepino extra', antecipadas: 'Nota antecipada',
  parciais: 'Pepino parcial', feitas: 'Notas feitas', pila: 'Despesa do Pila', outros: 'Outros', obs: 'OBS', depositos: 'Depósito' };
function descreverItem(nome, item) {
  const v = Number(nome === 'parciais' ? item.valorNota : item.valor) || 0;
  const quem = item.cliente || item.vendedora || item.tipo || item.desc || '';
  return [NOME_LISTA[nome] || 'Lançamento', quem, v ? R$(v) : ''].filter(Boolean).join(' · ');
}
function perguntarRemover(texto) {
  const d = $('#dlgRemover');
  $('#removerTxt').textContent = texto;
  d.returnValue = '';
  d.showModal();
  return new Promise((ok) => d.addEventListener('close', () => ok(d.returnValue === 'sim'), { once: true }));
}
let desfazerAcao = null, desfazerTimer = null;
function oferecerDesfazer(texto, acao) {
  const s = $('#desfazer');
  $('#desfazerTxt').textContent = texto;
  desfazerAcao = acao;
  $('#toast').classList.remove('show');
  s.classList.remove('show'); void s.offsetWidth; s.classList.add('show'); // reinicia a barrinha de 3 s
  clearTimeout(desfazerTimer);
  desfazerTimer = setTimeout(() => { s.classList.remove('show'); desfazerAcao = null; }, 3000);
}
$('#btnDesfazer').addEventListener('click', () => {
  clearTimeout(desfazerTimer);
  $('#desfazer').classList.remove('show');
  const acao = desfazerAcao; desfazerAcao = null;
  if (acao) { acao(); toast('Lançamento de volta ✓'); }
});

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function pintarTudo() {
  depOndeEscolhido = false;
  pintarCampos();
  pintarCamposRel();
  Object.keys(LISTAS).forEach(pintarLista);
  pintarTotais();
}

/* ---------- eventos dos campos ---------- */
// Data da folha mudou: o pepino extra é recalculado pela nova semana (só os pagamentos de segunda a domingo).
function recalcularPepinos() {
  const { ini, fim } = semanaDe(st.data);
  st.extras.forEach((x) => {
    if (x.pagamentos?.length) x.valor = arred(x.pagamentos.filter((p) => p.data >= ini && p.data <= fim).reduce((t, p) => t + p.valor, 0));
  });
  pintarLista('extras');
}

$$('[data-f]').forEach((el) => {
  el.addEventListener('input', () => {
    const k = el.dataset.f;
    st[k] = MONEY.includes(k) ? numero(el.value) : el.value;
    if (k === 'data') { st.dataManualEm = hoje(); recalcularPepinos(); pintarDiaLanc(); } // mudou à mão: vale só por hoje
    if (k === 'pinos') travarValorPepinos();
    salvarAtual(); pintarTotais();
  });
  if (el.hasAttribute('data-money')) {
    el.addEventListener('blur', () => { el.value = st[el.dataset.f] ? brl(st[el.dataset.f]) : ''; });
  }
});

$$('[data-pila]').forEach((b) => b.addEventListener('click', () => {
  rascunhos.pila = { id: uid(), tipo: b.dataset.pila, data: diaLanc(), valor: 0 };
  abrirLista('pila');
  pintarLista('pila');
  const rows = $$('[data-lista="pila"] .item');
  const ultima = rows[rows.length - 1];
  if (ultima) mostrarNoMeio(ultima); // sem abrir o teclado sozinho
}));

/* ---------- fotos dos comprovantes (ficam no aparelho, no IndexedDB: não pesam no salvamento) ---------- */
const fotosDb = () => new Promise((ok, erro) => {
  const r = indexedDB.open('caixa-fotos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('fotos');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => erro(r.error);
});
async function fotoSalvar(id, dataUrl) {
  const db = await fotosDb();
  return new Promise((ok, erro) => {
    const tx = db.transaction('fotos', 'readwrite');
    tx.objectStore('fotos').put(dataUrl, id);
    tx.oncomplete = () => ok();
    tx.onerror = () => erro(tx.error);
  });
}
async function fotoLer(id) {
  const db = await fotosDb();
  return new Promise((ok, erro) => {
    const r = db.transaction('fotos').objectStore('fotos').get(id);
    r.onsuccess = () => ok(r.result || null);
    r.onerror = () => erro(r.error);
  });
}
// Comprovante: diminui a foto (dá para ler e não ocupa muito espaço).
async function fotoComprovante(file) {
  return 'data:image/jpeg;base64,' + (await prepararFotoMax(file, 1400, 0.72));
}
async function verComprovante(dep, nome = 'depositos') {
  const url = dep.fotoId ? await fotoLer(dep.fotoId).catch(() => null) : null;
  if (!url) { toast('A foto não está neste aparelho.'); return; }
  $('#fotoTitulo').textContent = nome === 'pila' ? `Recibo · ${dep.tipo || 'Pila'} · ${R$(dep.valor)}`
    : `Comprovante · ${R$(dep.valor)} · ${fmtDia(dep.data)} · ${ONDE_CURTO[dep.onde] || ''}`;
  $('#fotoImg').src = url;
  $('#dlgFoto').showModal();
}
// Depósito antigo sem foto: dá para anexar depois.
async function anexarComprovante(dep, file, nome = 'depositos') {
  try {
    const url = await fotoComprovante(file);
    const id = dep.fotoId || uid();
    await fotoSalvar(id, url);
    dep.fotoId = id;
    salvarAtual(); pintarLista(nome);
    toast(nome === 'pila' ? 'Recibo anexado ✓' : 'Comprovante anexado ✓');
  } catch { toast('Não deu para guardar a foto.'); }
}

// Depósito só entra quando o vendedor lança: onde + valor + data + foto do comprovante. Nada é lançado sozinho.
let depFoto = null;
function pintarDepFoto() {
  $('#depFotoPrev').hidden = !depFoto;
  $('#depFotoBotoes').hidden = !!depFoto;
  $('#depFotoImg').src = depFoto || '';
}
$$('[data-dep-foto]').forEach((inp) => inp.addEventListener('change', async () => {
  const f = inp.files?.[0];
  inp.value = '';
  if (!f) return;
  try { depFoto = await fotoComprovante(f); } catch { toast('Não deu para abrir a foto.'); }
  pintarDepFoto();
}));
$('#depFotoTirar').addEventListener('click', () => { depFoto = null; pintarDepFoto(); });
$('#depFotoImg').addEventListener('click', () => { $('#fotoTitulo').textContent = 'Comprovante'; $('#fotoImg').src = depFoto; $('#dlgFoto').showModal(); });
$$('input[name="depOnde"]').forEach((r) => r.addEventListener('change', () => { depOndeEscolhido = true; }));
$('#depData').value = hoje();
$('#btnLancarDep').addEventListener('click', async () => {
  const valor = numero($('#depValor').value);
  if (!(valor > 0)) { toast('Digite o valor que você depositou.'); return; }
  if (!depFoto) { toast('Tire a foto do comprovante do depósito (📷 Câmera ou 🖼 Galeria).'); return; }
  const onde = $('input[name="depOnde"]:checked')?.value || tipoDeposito(st);
  const fotoId = uid();
  try { await fotoSalvar(fotoId, depFoto); } catch { toast('Não deu para guardar a foto. Tente de novo.'); return; }
  st.depositos.push({ id: uid(), data: $('#depData').value || hoje(), onde, valor, fotoId });
  $('#depValor').value = '';
  depFoto = null; pintarDepFoto();
  salvarAtual(); pintarLista('depositos'); pintarTotais();
  const { falta } = calcular();
  toast(`Depósito de ${R$(valor)} lançado (${ONDE_CURTO[onde]}).` + (falta > 0 ? ` Falta depositar ${R$(falta)}.` : falta === 0 ? ' Tudo depositado ✓' : ` Passou ${R$(-falta)}.`));
});

/* ---------- abas ---------- */
// Cada aba lembra onde parou: ao voltar para ela, a tela fica no mesmo lugar (também depois de atualizar).
let abaAtual = null;
const posicoes = (() => { try { return JSON.parse(sessionStorage.getItem('caixa.posicoes')) || {}; } catch { return {}; } })();
function guardarPosicao() {
  if (!abaAtual) return;
  posicoes[abaAtual] = scrollY;
  try { sessionStorage.setItem('caixa.posicoes', JSON.stringify(posicoes)); } catch {}
}
function abrirAba(nome) {
  if (nome === abaAtual) return;
  guardarPosicao();
  $$('[data-tab]').forEach((el) => { el.hidden = el.dataset.tab !== nome; });
  $$('[data-tabbtn]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tabbtn === nome)));
  try { sessionStorage.setItem('caixa.aba', nome); } catch {}
  abaAtual = nome;
  scrollTo({ top: posicoes[nome] || 0 });
}
$$('[data-tabbtn]').forEach((b) => b.addEventListener('click', () => abrirAba(b.dataset.tabbtn)));
// Botões que levam a outra aba ("Próximo", "Lançar pepino parcial ›"): a tela desliza para o lado até a aba e,
// se o botão aponta um quadro (data-alvo), desce suave até ele, sem selecionar campo nenhum.
const ORDEM_ABAS = ['receb', 'desp', 'dep', 'rel'];
function deslizarPara(aba, depois, { doTopo = false } = {}) {
  const m = $('main');
  const lado = ORDEM_ABAS.indexOf(aba) >= ORDEM_ABAS.indexOf(abaAtual) ? 1 : -1;
  const trocar = () => { abrirAba(aba); if (doTopo) scrollTo({ top: 0 }); }; // com quadro-alvo, desce a partir do topo
  if (!m.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { trocar(); depois?.(); return; }
  m.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${-lado * 70}px)`, opacity: 0 }],
    { duration: 170, easing: 'ease-in' }).onfinish = () => {
    trocar();
    m.animate([{ transform: `translateX(${lado * 70}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 230, easing: 'ease-out' }).onfinish = () => depois?.();
  };
}
$$('[data-ir]').forEach((b) => b.addEventListener('click', () => {
  document.activeElement?.blur();
  const alvo = b.dataset.alvo && document.getElementById(b.dataset.alvo);
  deslizarPara(b.dataset.ir, alvo ? () => {
    const topo = $('.topo')?.getBoundingClientRect().bottom || 0;
    scrollTo({ top: alvo.getBoundingClientRect().top + scrollY - topo - 12, behavior: 'smooth' });
  } : null, { doTopo: !!alvo });
}));

$$('[data-add]').forEach((b) => b.addEventListener('click', () => novaLinha(b.dataset.add)));
function novaLinha(nome, extra = {}) {
  abrirLista(nome); // a linha nova aparece aberta para digitar
  rascunhos[nome] = nome === 'feitas' ? { id: uid(), cliente: '', data: diaLanc(), tipo: '', ab: 0, rp: 0, valor: 0, ...extra }
    : { id: uid(), dia: diaLanc(), valor: 0, cidade: nome.startsWith('notas') || nome === 'extras' ? st.cidade : undefined, ...extra };
  pintarLista(nome);
  const rows = $$(`[data-lista="${nome}"] .item`);
  const ultima = rows[rows.length - 1];
  // A tela desce suave até o bloco novo no meio da tela; o teclado só abre quando a pessoa toca num campo.
  if (ultima) mostrarNoMeio(ultima);
}
// Quitou uma nota (25% ou 40/50%): pergunta se já lança a nota nova; "Sim" desce até Notas feitas com uma linha aberta (sem teclado).
function perguntarNovaNota(cliente = '') {
  const dlg = $('#dlgNovaNota');
  if (dlg.open || document.querySelector('dialog[open]')) return;
  dlg.returnValue = '';
  dlg.onclose = () => {
    if (dlg.returnValue !== 'sim') return;
    if (abaAtual !== 'receb') abrirAba('receb');
    novaLinha('feitas', { cliente, tipo: 'rp', ab: 0, rp: 1 }); // nome da cliente e reposição (ela acabou de pagar)
  };
  dlg.showModal();
}
// Rola a tela para o elemento ficar no meio da parte visível (entre o topo fixo e a barra de totais).
function mostrarNoMeio(el) {
  const topo = $('.topo')?.getBoundingClientRect().bottom || 0;
  const base = innerHeight - ($('.bar')?.offsetHeight || 0);
  const r = el.getBoundingClientRect();
  const livre = base - topo;
  const alvo = r.height < livre ? r.top - topo - (livre - r.height) / 2 : r.top - topo - 12;
  scrollTo({ top: scrollY + alvo, behavior: 'smooth' });
}

/* ---------- janelas ---------- */
// Com uma janela aberta (☰, ⚙, notificações, meta, folha…), a página de trás fica parada.
const travarFundo = () => document.documentElement.classList.toggle('com-janela', !!document.querySelector('dialog[open]'));
new MutationObserver(travarFundo).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });

/* ---------- teclado do celular ---------- */
// Enquanto digita: esconde a barra de totais de baixo (ela sobe junto com o teclado e tampa o campo)
// e deixa o campo no meio da tela, logo acima do teclado. "Concluído/Enter" do teclado confirma o campo.
// Só campos que abrem o teclado: data, hora e listas abrem um seletor do Android, e com eles o app não pode
// esconder a barra nem deixar o espaço do teclado (o "voltar" fecha o seletor e o espaço ficava sobrando).
// Data: tocar em qualquer parte do campo abre o calendário (no Android só o ícone abria; o resto marcava o ano).
document.addEventListener('click', (e) => {
  const el = e.target.closest?.('input[type="date"], input[type="time"], input[type="month"]');
  if (!el || el.readOnly || el.disabled || !el.showPicker) return;
  try { el.showPicker(); } catch { /* já aberto ou sem permissão: segue o padrão do navegador */ }
});
const ehCampo = (el) => el && !el.readOnly && el.matches?.('input:not([type="radio"]):not([type="checkbox"]):not([type="file"])'
  + ':not([type="date"]):not([type="time"]):not([type="datetime-local"]):not([type="month"]):not([type="week"])'
  + ':not([type="color"]):not([type="range"]), textarea');
// Num lançamento aberto (linha nova ou em edição), centraliza a linha inteira na parte visível, entre o topo fixo
// e o teclado, para não ficar cortada; se ela não couber, centraliza só o campo.
function centralizar() {
  const el = document.activeElement;
  if (!ehCampo(el)) return;
  const linha = el.closest('.item--editando');
  const vv = window.visualViewport;
  const altura = vv ? vv.height : innerHeight;
  const topo = $('.topo')?.getBoundingClientRect().bottom || 0;
  const livre = altura - topo;
  if (linha && linha.offsetHeight + 16 <= livre) {
    const r = linha.getBoundingClientRect();
    scrollTo({ top: r.top + scrollY - topo - (livre - r.height) / 2, behavior: 'smooth' });
    return;
  }
  el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
}
document.addEventListener('focusin', (e) => {
  if (!ehCampo(e.target)) return;
  document.documentElement.classList.add('digitando');
  setTimeout(centralizar, 350); // espera o teclado abrir
});
document.addEventListener('focusout', () => {
  setTimeout(() => { if (!ehCampo(document.activeElement)) document.documentElement.classList.remove('digitando'); }, 100);
});
// O "voltar" do Android fecha o teclado mas deixa o campo selecionado: quando a tela volta ao tamanho cheio,
// solta o campo para sumir o espaço do teclado e voltar a barra de totais.
let alturaCheia = window.visualViewport?.height || innerHeight, tecladoAberto = false;
function vigiarTeclado() {
  const vv = window.visualViewport;
  if (!vv) return;
  alturaCheia = Math.max(alturaCheia, vv.height, innerHeight);
  const aberto = vv.height < alturaCheia * 0.8;
  if (tecladoAberto && !aberto && ehCampo(document.activeElement) && document.activeElement.tagName !== 'SELECT') {
    document.activeElement.blur();
  }
  tecladoAberto = aberto;
  if (aberto) setTimeout(centralizar, 50);
}
window.visualViewport?.addEventListener('resize', vigiarTeclado);
addEventListener('orientationchange', () => { alturaCheia = 0; tecladoAberto = false; });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && ehCampo(e.target) && e.target.tagName === 'INPUT') {
    e.preventDefault();
    e.target.blur();
  }
});

/* ---------- leitura por foto (IA) ---------- */
let cliente = null;
function getCliente() {
  const key = ls.get(KEY_API, '');
  if (!key) return null;
  if (!cliente || cliente.apiKey !== key) {
    // O app roda só no aparelho do próprio dono, com a chave dele; por isso a chamada sai direto do navegador.
    cliente = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  }
  return cliente;
}

// Diminui a foto (celular tira fotos enormes) e devolve base64 JPEG.
const prepararFoto = (file) => prepararFotoMax(file, 1800, 0.85);
async function prepararFotoMax(file, max, qualidade) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k);
  cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', qualidade).split(',')[1];
}

const ITEM_NOTA = {
  type: 'object', additionalProperties: false,
  required: ['numero', 'cliente', 'cidade', 'faixa', 'valor', 'valor_total', 'devolucao', 'duvida'],
  properties: {
    numero: { type: 'string', description: 'Número da nota, como está escrito' },
    faixa: { type: 'string', enum: ['25', '40', '50', ''], description: 'Faixa em que a nota foi paga, como está marcado na nota; vazio se não der para ver' },
    cliente: { type: 'string', description: 'Nome da cliente / compradora' },
    cidade: { type: 'string' },
    valor: { type: 'number', description: 'Valor pago/quitado, em reais' },
    valor_total: { type: 'number', description: 'Valor total da nota, se aparecer; senão 0' },
    devolucao: { type: 'number', description: 'TOTAL DE DEVOLUCOES da nota, se aparecer; senão 0' },
    duvida: { type: 'string', description: 'O que ficou ilegível ou duvidoso; vazio se tudo claro' },
  },
};

const SCHEMA_NOTAS = {
  type: 'object', additionalProperties: false, required: ['notas'],
  properties: { notas: { type: 'array', items: ITEM_NOTA } },
};

const ITEM_EXTRA = {
  type: 'object', additionalProperties: false, required: ['numero', 'cidade', 'valor', 'vendedora', 'duvida'],
  properties: {
    numero: { type: 'string' }, cidade: { type: 'string' }, valor: { type: 'number' },
    vendedora: { type: 'string', description: 'Nome da vendedora/cliente escrito na linha' },
    duvida: { type: 'string' },
  },
};

// Pepino extra (nota impressa): a IA devolve também cada pagamento com a data; o app soma só os da semana.
const ITEM_PEPINO = {
  type: 'object', additionalProperties: false,
  required: ['numero', 'cidade', 'valor', 'vendedora', 'pagamentos', 'duvida'],
  properties: {
    numero: { type: 'string' }, cidade: { type: 'string' },
    valor: { type: 'number', description: '"Recebi o valor de R$…" se aparecer; senão 0' },
    vendedora: { type: 'string', description: 'Nome da cliente (linha antes do CPF)' },
    pagamentos: {
      type: 'array', description: 'Cada linha da seção PAGAMENTOS',
      items: {
        type: 'object', additionalProperties: false, required: ['data', 'valor'],
        properties: { data: { type: 'string', description: 'AAAA-MM-DD' }, valor: { type: 'number' } },
      },
    },
    duvida: { type: 'string' },
  },
};
const SCHEMA_EXTRAS = {
  type: 'object', additionalProperties: false, required: ['itens'],
  properties: { itens: { type: 'array', items: ITEM_PEPINO } },
};

const linhaDesc = {
  type: 'object', additionalProperties: false, required: ['desc', 'valor'],
  properties: { desc: { type: 'string' }, valor: { type: 'number' } },
};
const SCHEMA_FOLHA = {
  type: 'object', additionalProperties: false,
  required: ['cidade', 'nome', 'data', 'semana', 'foiCobrar', 'vPep5', 'qtNotas', 'qtNotasDeixadas', 'pinos', 'antecipados',
    'valorPepinos', 'pepinoParcial', 'notas25', 'notas4050', 'depEspecie', 'depPix', 'depBanco', 'vale', 'ajuda', 'salario',
    'mecanica', 'despSupervisor', 'excedido', 'outros', 'obs', 'extras', 'valorDeixado', 'assinatura', 'duvidas'],
  properties: {
    cidade: { type: 'string' }, nome: { type: 'string' },
    data: { type: 'string', description: 'Data no formato AAAA-MM-DD, ou vazio' },
    semana: { type: 'string' }, foiCobrar: { type: 'number' },
    vPep5: { type: 'number', description: 'Valor impresso em V. PEP. 5%, só para conferir; 0 se não tiver' },
    qtNotas: { type: 'string' },
    qtNotasDeixadas: { type: 'string' }, pinos: { type: 'string' },
    antecipados: { type: 'number' }, valorPepinos: { type: 'number' }, pepinoParcial: { type: 'number' },
    notas25: { type: 'number', description: 'Total escrito no campo NOTAS 25%' },
    notas4050: { type: 'number', description: 'Total escrito no campo NOTAS 40% e 50%' },
    depEspecie: { type: 'number' }, depPix: { type: 'number' }, depBanco: { type: 'number' }, salario: { type: 'number', description: 'Salário do vendedor; 0 se não tiver' },
    vale: { type: 'number' }, ajuda: { type: 'number' }, mecanica: { type: 'number' },
    despSupervisor: { type: 'number' }, excedido: { type: 'number' },
    outros: { type: 'array', items: linhaDesc }, obs: { type: 'array', items: linhaDesc },
    extras: { type: 'array', items: ITEM_EXTRA },
    valorDeixado: { type: 'number' }, assinatura: { type: 'string' },
    duvidas: { type: 'string', description: 'Campos ilegíveis ou duvidosos; vazio se tudo claro' },
  },
};

const CONTEXTO = `Você ajuda um vendedor/cobrador de vendas a prazo no Brasil a fazer o fechamento de caixa semanal.
Os documentos são fotos de papéis, muitas vezes escritos à mão. Valores estão em reais no formato brasileiro
(1.329,75 = mil trezentos e vinte e nove reais e setenta e cinco centavos); devolva os números com ponto decimal (1329.75).
Copie números de nota e nomes exatamente como estão escritos. Nunca invente: campo vazio ou ilegível vira "" ou 0,
e você explica a dúvida no campo de dúvida.`;

const PEDIDOS = {
  notas: {
    schema: SCHEMA_NOTAS,
    texto: `As fotos são de notas (cupons impressos em impressora térmica) que a empresa entrega às clientes.
Cada nota tem: no topo "N. 117613" (esse é o número da nota; o número grande embaixo dele e o código de barras NÃO são),
Representante, DATA DO ACERTO, nome da cliente (linha antes do CPF), endereço, "Cidade:XXX UF:AC", os itens,
"TOTAL R$616,00" (total da nota), às vezes DEVOLUCOES ou COMISSAO ("TOTAL DE COMISSAO R$308,00"), PAGAMENTOS
("Total de pagamentos:616,00") e no final "Recebi o valor de R$616,00" seguido de:
- "Nota quitada com 25% de desconto…" → faixa "25";
- "Nota quitada." sem porcentagem → faixa "50" se a comissão for metade do TOTAL, "40" se for 40% do TOTAL
  (sem comissão visível, use "40");
- se não der para ver o final, faixa vazia.
Em "valor" coloque o valor RECEBIDO ("Recebi o valor de R$…" ou "Total de pagamentos"), não o TOTAL; o TOTAL vai em
"valor_total"; o "TOTAL DE DEVOLUCOES" (se houver) vai em "devolucao". Liste cada nota que aparece (uma foto pode ter várias; não repita a mesma nota). Para cada uma: número,
cliente, cidade (como está escrita, ex.: RIO BRANCO, PORTO ACRE, CZS, BRASILEIA), faixa, valor, valor_total e devolucao.`,
  },
  extras: {
    schema: SCHEMA_EXTRAS,
    texto: `As fotos são de "pepino extra": notas impressas (cupom térmico) iguais às outras notas da empresa.
Cada foto pode ser só o TOPO da nota (com "N. 117613", nome da cliente antes do CPF, "Cidade:XXX UF"), só o FINAL
(seção PAGAMENTOS com linhas "DD/MM/AA valor", "Total de pagamentos", "Recebi o valor de R$…") ou a nota inteira.
Para cada foto devolva um item: número, cidade, nome da cliente em "vendedora", "valor" = "Recebi o valor" (0 se não
aparecer) e em "pagamentos" cada linha de pagamento com a data (AAAA-MM-DD) e o valor. Campo que não aparece na foto
fica vazio/0/lista vazia. A impressora usa zero cortado (Ø): "88/10/26" é 08/10/2026 e "616,08" é 616,00.`,
  },
  folha: {
    schema: SCHEMA_FOLHA,
    texto: `A foto é uma folha "CAIXA" de fechamento (pode estar em branco ou preenchida à mão; a foto pode estar de lado
ou de cabeça para baixo, leia na orientação certa). Campos da folha:
CIDADE, NOME, DATA, SEMANA, FOI COBRAR R$ (foiCobrar), QT. DE NOTAS (qtNotas), ANTECIPADOS R$, V. PEP. 5% (vPep5),
QT. NOTAS DEIXADAS, Nº DE PINOS, VALOR DOS PEPINOS, PEPINO PARCIAL, PEPINO EXTRA (ignore o total, é calculado),
NOTAS 25% (notas25), NOTAS 40% e 50% (notas4050), RECEBIMENTO (ignore, é calculado), DEPTO. EMPRESA ESPÉCIE (depEspecie),
DEPTO PIX (depPix), DEPTO BANCO/TED/TRANS. (depBanco), VALE ADIANTADO (vale), AJUDA DE CUSTO (ajuda), MECÂNICA,
DESPESAS SUPERVISOR, EXCEDIDO DA DESPESA (excedido), OUTROS e OBS (cada linha escrita vira {desc, valor}; se o valor
estiver entre parênteses, ele é o valor da linha; uma linha de salário do vendedor vai para "salario", não para outros),
VALOR DEIXADO, ASSINATURA VENDEDOR.
À direita há blocos "VENDEDORA:" com colunas Nº, CIDADE, VALOR — são os pepinos extras: cada bloco preenchido vira um item
de "extras" (vendedora = nome escrito depois de VENDEDORA:).
A folha "em branco" já vem com o cabeçalho IMPRESSO (CIDADE, NOME, DATA, SEMANA, FOI COBRAR, QT. DE NOTAS): leia sempre
esses campos impressos, principalmente a SEMANA (só o número). Os campos sem nada escrito ficam vazios/0.`,
  },
};

async function lerFotos(tipo, files) {
  const modo = modoLeitura();
  if (modo === 'gratis') { await lerFotosGratis(tipo, files); return; }
  const api = getCliente();
  if (!api) {
    await lerFotosGratis(tipo, files); // sem chave da IA: usa a leitura gratuita
    return;
  }
  const pedido = PEDIDOS[tipo === 'notas' ? 'notas' : tipo];
  carregando(true);
  progressoSimulado(files.length > 1 ? `A IA está lendo ${files.length} fotos…` : 'A IA está lendo a foto…');
  try {
    const imagens = await Promise.all(files.slice(0, 20).map(prepararFoto));
    const pedidoIA = {
      model: MODOS[modo].modelo,
      max_tokens: 16000,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: pedido.schema } },
      system: CONTEXTO,
      messages: [{
        role: 'user',
        content: [
          ...imagens.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })),
          { type: 'text', text: pedido.texto },
        ],
      }],
    };
    // Na IA mais precisa, se ela recusar por engano, a própria Anthropic refaz com outro modelo.
    const resp = modo === 'precisa'
      ? await api.beta.messages.create({ ...pedidoIA, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
      : await api.messages.create(pedidoIA);
    if (resp.stop_reason === 'refusal') throw new Error('A IA não quis ler esta foto. Tente outra foto.');
    if (resp.stop_reason === 'max_tokens') throw new Error('Fotos demais de uma vez. Mande menos fotos por vez.');
    const txt = resp.content.find((b) => b.type === 'text')?.text;
    if (!txt) throw new Error('A IA não devolveu nada. Tente de novo.');
    aplicar(tipo, JSON.parse(txt));
  } catch (e) {
    console.error(e);
    toast(mensagemErro(e));
  } finally {
    carregando(false);
  }
}

/* ---------- leitura gratuita (no celular) ---------- */
const FOLHA_VAZIA = {
  cidade: '', nome: '', data: '', semana: '', foiCobrar: 0, vPep5: 0, qtNotas: '', qtNotasDeixadas: '', pinos: '',
  antecipados: 0, valorPepinos: 0, pepinoParcial: 0, notas25: 0, notas4050: 0, depEspecie: 0, depPix: 0, depBanco: 0,
  vale: 0, ajuda: 0, salario: 0, mecanica: 0, despSupervisor: 0, excedido: 0, outros: [], obs: [], extras: [],
  valorDeixado: 0, assinatura: '', duvidas: '',
};

async function lerFotosGratis(tipo, files) {
  // Porcentagem geral: foto i de n (e, na folha, tentativa t de T) somadas ao progresso da leitura atual.
  const passo = (txt, i = 0, n = 1) => (m) => {
    if (m.status === 'recognizing text') {
      const t = m.total > 1 ? (m.tentativa - 1 + m.progress) / m.total : m.progress;
      progresso({ titulo: txt + (m.tentativa > 1 ? ` (tentativa ${m.tentativa} de ${m.total})` : ''), pct: (i + t) / n, etapa: i });
    } else if (/load|initializ/.test(m.status)) progresso({ titulo: 'Preparando o leitor… (na 1ª vez baixa uns arquivos)' });
  };
  const nome = tipo === 'folha' ? null : tipo === 'extras' ? 'Foto' : 'Nota';
  carregando(true, 'Preparando o leitor…', { etapas: nome ? files.map((_, i) => `${nome} ${i + 1}`) : [] });
  try {
    if (tipo === 'folha') {
      const r = await lerFolhaGratis(files[0], passo('Lendo a folha…'));
      if (!r.achados) { mostrarDiagnostico('a folha'); return; }
      // Folha preenchida à mão não sai na leitura gratuita: só o cabeçalho impresso.
      aplicarFolha({ ...FOLHA_VAZIA, ...r, cidade: r.cidade || '', duvidas: r.achados < 6 ? 'confira os campos do cabeçalho.' : '' });
      salvarAtual(); pintarTotais();
      return;
    }
    if (tipo === 'extras') {
      const msgs = [];
      for (let i = 0; i < files.length; i++) {
        const rot = files.length > 1 ? `Lendo foto ${i + 1} de ${files.length}…` : 'Lendo o pepino extra…';
        msgs.push(aplicarPepino(await lerPepinoGratis(files[i], passo(rot, i, files.length), semanaDe(st.data))));
      }
      toast(msgs.join(' '));
      return;
    }
    let n25 = 0, n4050 = 0, duvidas = 0;
    for (let i = 0; i < files.length; i++) {
      const rot = files.length > 1 ? `Lendo nota ${i + 1} de ${files.length}…` : 'Lendo a nota…';
      const n = await lerNotaGratis(files[i], passo(rot, i, files.length));
      const destino = n.faixa === '40' || n.faixa === '50' ? 'notas4050' : 'notas25';
      destino === 'notas25' ? n25++ : n4050++;
      if (n.faltou.length) duvidas++;
      st[destino].push({
        id: uid(), numero: n.numero, cliente: n.cliente, cidade: n.cidade || st.cidade, valor: n.valor,
        total: n.total || 0, devolucao: n.devolucao || 0, dia: diaLanc(),
        // Da nota só importam o valor recebido e a faixa: fica amarela só quando um dos dois está em dúvida.
        faixa: n.faixa, conferir: n.faltou.length > 0,
        nota: n.faltou.length ? 'Confira: ' + n.faltou.join(', ') : '',
      });
      pintarLista(destino);
      salvarAtual(); pintarTotais();
    }
    toast(`${files.length} nota(s) lida(s): ${n25} em 25%, ${n4050} em 40/50%.` + (duvidas ? ` ${duvidas} em amarelo para conferir.` : ''));
  } catch (e) {
    console.error(e);
    toast(e.message || 'Não deu para ler a foto.');
  } finally {
    carregando(false);
  }
}

// Quando a leitura gratuita não acha nada: mostra o que o leitor enxergou (para o vendedor mandar print).
function mostrarDiagnostico(oque) {
  const u = ultimaLeitura();
  $('#diagTitulo').textContent = `Não consegui ler ${oque}`;
  $('#diagImg').src = u ? u.canvas.toDataURL('image/jpeg', 0.6) : '';
  $('#diagImg').hidden = !u;
  $('#diagTexto').textContent = u ? (u.texto.trim() || '(nenhum texto)').slice(0, 1200) : '';
  $('#dlgDiag').showModal();
}

function mensagemErro(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'Chave da IA inválida. Confira em ⚙.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'Essa chave não tem permissão. Confira em ⚙.';
  if (e instanceof Anthropic.RateLimitError) return 'Muitas leituras seguidas. Espere um pouco e tente de novo.';
  if (e instanceof Anthropic.APIConnectionError) return 'Sem internet. A leitura por foto precisa de conexão.';
  if (e instanceof Anthropic.APIError) return 'Erro na IA (' + (e.status || '?') + '). Tente de novo.';
  return e.message || 'Não deu para ler a foto.';
}

function aplicar(tipo, r) {
  if (tipo === 'notas') {
    let n25 = 0, n4050 = 0, semFaixa = 0;
    r.notas.forEach((n) => {
      const destino = n.faixa === '40' || n.faixa === '50' ? 'notas4050' : 'notas25';
      if (!n.faixa) semFaixa++;
      destino === 'notas25' ? n25++ : n4050++;
      st[destino].push({
        id: uid(), numero: n.numero, cliente: n.cliente, cidade: n.cidade || st.cidade, valor: arred(n.valor),
        total: arred(n.valor_total || 0), devolucao: arred(n.devolucao || 0), dia: diaLanc(), faixa: n.faixa, conferir: true,
        nota: [n.faixa ? '' : 'não deu para ver se foi 25% ou 40/50% — confira', n.duvida,
          n.valor_total && n.valor_total !== n.valor ? `total da nota ${R$(n.valor_total)}` : '']
          .filter(Boolean).join(' · '),
      });
    });
    pintarLista('notas25'); pintarLista('notas4050');
    toast(r.notas.length
      ? `${r.notas.length} nota(s): ${n25} em 25%, ${n4050} em 40/50%.` + (semFaixa ? ` ${semFaixa} sem faixa, confira!` : ' Confira!')
      : 'Nenhuma nota encontrada na foto.');
  } else if (tipo === 'extras') {
    const msgs = r.itens.map((n) => aplicarPepino({
      numero: n.numero, cliente: n.vendedora, cidade: n.cidade, recebi: n.valor,
      pagamentos: n.pagamentos || [], topo: !!(n.numero || n.vendedora || n.cidade), fim: !!(n.pagamentos?.length || n.valor),
    }));
    toast(msgs.length ? msgs.join(' ') : 'Nada encontrado na foto.');
  } else if (tipo === 'folha') {
    aplicarFolha(r);
  }
  salvarAtual(); pintarTotais();
}

/* ---------- pepino extra: 2 fotos (topo + final) e só o que foi pago na semana ---------- */
const dataBR = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');

// Recebe a leitura de uma foto (topo, final ou a nota inteira) e junta na nota certa:
// foto do topo cria a nota (nº, cidade, cliente) esperando o final; foto do final completa a última nota que espera.
function aplicarPepino(r) {
  const semana = semanaDe(st.data);
  let item = null, msg = '';
  if (r.fim && !r.topo) item = [...st.extras].reverse().find((x) => x.esperaFinal);
  if (!item) {
    item = { id: uid(), dia: diaLanc(), numero: '', cidade: '', vendedora: '', valor: 0, conferir: true };
    st.extras.push(item);
  }
  if (r.topo) {
    item.temTopo = true;
    item.numero = item.numero || r.numero;
    item.vendedora = item.vendedora || r.cliente;
    if (!item.cidade) { item.cidade = r.cidade || st.cidade; item.cidadeDaFolha = !r.cidade; }
  }
  if (r.fim) {
    item.esperaFinal = false;
    const pagos = r.pagamentos || [];
    const daSemana = pagos.filter((p) => p.data >= semana.ini && p.data <= semana.fim);
    const fora = pagos.filter((p) => !daSemana.includes(p));
    item.pagamentos = pagos;
    item.valor = arred(daSemana.reduce((t, p) => t + p.valor, 0));
    const avisos = [];
    if (!pagos.length && r.recebi) {
      item.valor = arred(r.recebi);
      avisos.push('não li as datas dos pagamentos: usei o "Recebi o valor", confira se é tudo desta semana');
    }
    if (fora.length) avisos.push('fora desta semana, não lançado: ' + fora.map((p) => `${dataBR(p.data)} ${R$(p.valor)}`).join(', '));
    pagos.filter((p) => p.lida).forEach((p) => avisos.push(`data lida "${p.lida}", considerei ${dataBR(p.data)}`));
    if (!item.valor && !avisos.length) avisos.push('nenhum valor lido');
    if (!item.temTopo) avisos.push('falta a foto do topo (nº, cidade e cliente)');
    else {
      const falta = [!item.numero && 'número', !item.vendedora && 'cliente'].filter(Boolean);
      if (falta.length) avisos.push(`não li ${falta.join(' e ')} no topo: digite`);
      if (item.cidadeDaFolha) avisos.push('cidade não lida, usei a da folha');
    }
    item.nota = avisos.join(' · ');
    item.conferir = avisos.length > 0;
    msg = `Pepino${item.numero ? ` nº ${item.numero}` : ''}${item.vendedora ? ` (${item.vendedora})` : ''}: ${R$(item.valor)} desta semana.` + (fora.length ? ` ${fora.length} pagamento(s) de outra semana ficaram de fora.` : '');
  } else {
    item.esperaFinal = true;
    item.conferir = true;
    item.nota = 'falta a foto do final (pagamentos)';
    msg = `Topo lido${item.numero ? ` (nº ${item.numero})` : ''}${item.vendedora ? `: ${item.vendedora}` : ''}. Agora tire a foto do FINAL da nota.`;
  }
  salvarAtual(); pintarLista('extras'); pintarTotais();
  return msg;
}

const itemExtra = (n) => ({
  id: uid(), dia: diaLanc(), numero: n.numero, cidade: n.cidade, valor: arred(n.valor), vendedora: n.vendedora,
  conferir: true, nota: n.duvida,
});

const soDigitos = (v) => String(v || '').replace(/\D/g, '');
// Tem algo lançado além do cabeçalho impresso?
const temLancamentos = (f) => Object.keys(LISTAS).some((k) => f[k]?.length)
  || MONEY.some((k) => k !== 'foiCobrar' && Number(f[k]) > 0);

function aplicarFolha(r) {
  const temAlgo = Object.entries(r).some(([k, v]) => k !== 'duvidas' && (Array.isArray(v) ? v.length : v));
  if (!temAlgo) {
    toast('Não achei nada na folha. Tente uma foto mais nítida, com a folha inteira.');
    return;
  }
  // Folha de outra semana: guarda o fechamento atual e começa um novo, para não misturar as semanas.
  const outraSemana = (r.semana && st.semana && soDigitos(r.semana) !== soDigitos(st.semana))
    || (/^\d{4}-\d{2}-\d{2}$/.test(r.data) && st.data && r.data !== st.data && soDigitos(r.semana) !== soDigitos(st.semana));
  let aviso = '';
  if (outraSemana) {
    if (temLancamentos(st)) {
      guardar(st);
      aviso = ` O fechamento da semana ${st.semana || 'anterior'} foi salvo em ☰.`;
    }
    st = novo();
  }
  ['cidade', 'nome', 'semana', 'qtNotas', 'qtNotasDeixadas', 'pinos', 'assinatura'].forEach((k) => { if (r[k]) st[k] = r[k]; });
  if (/^\d{4}-\d{2}-\d{2}$/.test(r.data)) st.data = r.data;
  MONEY.forEach((k) => { if (r[k]) st[k] = arred(r[k]); });
  if (r.valorPepinos) st.valorPepinos = arred(r.valorPepinos);

  const deps = [['empresa', r.depEspecie], ['banco', r.depBanco], ['pix', r.depPix]].filter(([, v]) => v > 0);
  if (deps.length) st.depositos = deps.map(([onde, v]) => ({ id: uid(), data: st.data || hoje(), onde, valor: arred(v), conferir: true }));
  // Na folha só aparece o total das notas; vira uma linha "total da folha" que pode ser trocada pelas notas uma a uma.
  [['notas25', r.notas25], ['notas4050', r.notas4050]].forEach(([k, v]) => {
    if (v) st[k] = [{ id: uid(), numero: '', cliente: 'Total escrito na folha', cidade: st.cidade, valor: arred(v), conferir: true }];
  });
  if (r.extras.length) st.extras = r.extras.map(itemExtra);
  if (r.pepinoParcial) st.parciais = [{ id: uid(), dia: st.data || hoje(), cliente: 'Escrito na folha', valor: arred(r.pepinoParcial), conferir: true }];
  if (r.antecipados) st.antecipadas = [{ id: uid(), dia: st.data || hoje(), cliente: 'Escrito na folha', valor: arred(r.antecipados), conferir: true }];
  if (r.valorDeixado || numero(r.qtNotasDeixadas)) {
    st.feitas = [{ id: uid(), data: st.data || hoje(), qtd: String(r.qtNotasDeixadas || ''), valor: arred(r.valorDeixado), conferir: true }];
  }
  if (r.outros.length) st.outros = r.outros.map((o) => ({ id: uid(), desc: o.desc, valor: arred(o.valor), conferir: true }));
  if (r.obs.length) st.obs = r.obs.map((o) => ({ id: uid(), desc: o.desc, valor: arred(o.valor), conferir: true }));
  pintarTudo();
  const pag = semanaPagamento(st);
  const sem = pag === null ? ' Não achei a semana, preencha à mão.'
    : ` Semana ${st.semana}${pag ? ' (semana de pagamento)' : ''}.`;
  // Confere o "foi cobrar" com o V. PEP. 5% impresso: se não bater, algum dos dois foi lido errado.
  const conf = r.vPep5 && r.foiCobrar && Math.abs(arred(r.foiCobrar * 0.05) - r.vPep5) > 0.01
    ? ` ⚠ Confira o "Foi cobrar": 5% dele dá ${R$(r.foiCobrar * 0.05)}, mas a folha diz ${R$(r.vPep5)}.` : '';
  toast((r.duvidas ? 'Folha lida. Atenção: ' + r.duvidas : 'Folha lida!') + sem + conf + aviso);
}

$$('input[data-ler]').forEach((inp) => inp.addEventListener('change', () => {
  const files = [...inp.files];
  inp.value = '';
  if (files.length) lerFotos(inp.dataset.ler, files);
}));

/* ---------- carregamento: foguete subindo ---------- */
// carregando(true, 'Lendo…', { etapas: ['Nota 1', 'Nota 2'] }) abre; progresso({ pct, titulo, etapa }) atualiza.
// Sem porcentagem de verdade (IA, gerar a folha), a porcentagem anda sozinha até perto de 90% e completa no fim.
let simulacao = null, fechando = null;
function carregando(on, txt, { etapas = [] } = {}) {
  clearInterval(simulacao);
  clearTimeout(fechando);
  simulacao = null;
  if (!on) {
    progresso({ pct: 1 }); // o foguete chega no topo antes de sumir
    fechando = setTimeout(() => { $('#carregando').hidden = true; }, 350);
    return;
  }
  $('#carregando').hidden = false;
  $('#carregandoEtapas').innerHTML = etapas.length > 1 ? etapas.map((t) => `<span>${esc(t)}</span>`).join('') : '';
  progresso({ pct: 0, titulo: txt || 'Carregando…', etapa: 0 });
}
function progresso({ pct, titulo, etapa } = {}) {
  if (titulo) $('#carregandoTxt').textContent = titulo;
  if (pct != null) {
    const p = Math.max(0, Math.min(1, pct));
    $('#foguete').style.setProperty('--p', p);
    $('#carregandoPct').textContent = Math.round(p * 100) + '%';
  }
  if (etapa != null) {
    $$('#carregandoEtapas span').forEach((el, i) => {
      el.classList.toggle('feita', i < etapa);
      el.classList.toggle('atual', i === etapa);
      el.textContent = el.textContent.replace(/ ✓$/, '') + (i < etapa ? ' ✓' : '');
    });
  }
}
// Para o que não informa porcentagem: sobe devagar e nunca passa de 90% antes de terminar.
function progressoSimulado(titulo) {
  let p = 0;
  progresso({ pct: 0, titulo });
  clearInterval(simulacao);
  simulacao = setInterval(() => { p += (0.9 - p) * 0.06; progresso({ pct: p }); }, 200);
}

/* ---------- salvar / lista / novo ---------- */
function guardar(f) {
  const salvos = ls.get(KEY_SALVOS, []).filter((s) => s.id !== f.id);
  salvos.unshift(structuredClone(f));
  ls.set(KEY_SALVOS, salvos);
}
// Depois de salvar o fechamento, ele se salva sozinho a cada 30 minutos se algo mudou (nota, valor, qualquer coisa).
const KEY_AUTO = 'caixa.autoSalvar';
const AUTO_MIN = 30;
const horaCurta = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function pintarAutoSalvo() {
  const a = ls.get(KEY_AUTO, null);
  const el = $('#autoSalvo');
  el.hidden = !(a && a.id === st.id);
  if (!el.hidden) el.textContent = `Salvamento automático a cada ${AUTO_MIN} min quando houver mudança · último às ${horaCurta(a.em)}`;
}
function salvarFechamento() {
  guardar(st);
  ls.set(KEY_AUTO, { id: st.id, em: Date.now(), copia: JSON.stringify(st) });
  pintarAutoSalvo();
  toast('Fechamento salvo. Agora ele se salva sozinho a cada 30 minutos se houver mudança.');
}
$('#btnSalvar').addEventListener('click', salvarFechamento);
function autoSalvar() {
  const a = ls.get(KEY_AUTO, null);
  if (!a || a.id !== st.id || Date.now() - a.em < AUTO_MIN * 60000) return;
  sincronizar();
  const copia = JSON.stringify(st);
  if (copia === a.copia) return; // nada mudou desde o último salvamento
  guardar(st);
  ls.set(KEY_AUTO, { id: st.id, em: Date.now(), copia });
  pintarAutoSalvo();
  toast('Fechamento salvo automaticamente.');
}
setInterval(autoSalvar, 60000);
pintarAutoSalvo();
document.addEventListener('visibilitychange', () => { if (!document.hidden) autoSalvar(); });

// Iniciar nova semana: guarda a semana atual (fica em ☰) e começa outra com os números zerados.
$('#btnNovaSemana').addEventListener('click', () => {
  if (!confirm('Iniciar nova semana?\n\nA semana atual fica salva (☰ Fechamentos salvos) e os números voltam a zero.')) return;
  sincronizar();
  if (temLancamentos(st) || Number(st.foiCobrar) > 0) guardar(st);
  st = novo();
  salvarAtual(); pintarTudo(); pintarAutoSalvo();
  scrollTo({ top: 0, behavior: 'smooth' });
  toast('Semana anterior salva. Nova semana começou ✓');
});

$('#btnNovo').addEventListener('click', () => {
  if (!confirm('Começar um fechamento novo? Salve este antes se quiser guardar.')) return;
  st = novo();
  salvarAtual(); pintarTudo(); pintarAutoSalvo();
  scrollTo({ top: 0, behavior: 'smooth' });
});

$('#btnLista').addEventListener('click', () => {
  pintarMeta();
  const salvos = ls.get(KEY_SALVOS, []);
  const box = $('#listaSalvos');
  box.innerHTML = salvos.length ? '' : '<p class="vazio">Nenhum fechamento salvo.</p>';
  // Semanas salvas sem a comissão (de antes da Média do salário): calcula e guarda.
  let completou = false;
  salvos.forEach((s) => { if (s.comissao?.bonus == null) { const com = comissaoDe(s); if (com) { s.comissao = com; completou = true; } } });
  if (completou) ls.set(KEY_SALVOS, salvos);
  salvos.forEach((s) => {
    const c = calcular(s);
    const d = s.data ? new Date(s.data + 'T12:00').toLocaleDateString('pt-BR') : '';
    const row = document.createElement('div');
    row.className = 'salvo' + (s.comissao ? ' salvo--chip' : '');
    row.innerHTML = `<button type="button" class="salvo__abrir">
        <b>${esc(d)} · Semana ${esc(s.semana || '-')}</b>
        <span>${esc(s.nome)} · ${esc(s.cidade)} — Recebimento ${R$(c.recebimento)}</span>
      </button>
      ${s.comissao ? `<button type="button" class="sal-chip sal-chip--${s.comissao.voltou ? 'voltou' : s.comissao.taxa}">${
        s.comissao.voltou ? 'Voltou para 15%' : `Comissão ${s.comissao.taxa}%`} · salário ${R$(s.comissao.salario)} <span aria-hidden="true">✎</span></button>` : ''}

      <button type="button" class="item__del" aria-label="Apagar">✕</button>`;
    // Tocar na etiqueta da comissão: muda 13% ↔ 15% só nesta semana, sem carregar o salvamento.
    row.querySelector('.sal-chip')?.addEventListener('click', () => {
      const lista = ls.get(KEY_SALVOS, []);
      const x = lista.find((y) => y.id === s.id);
      if (!x?.comissao) return;
      const para = x.comissao.taxa === 13 ? 15 : 13;
      const r = numero(x.comissao.recebido) || calcular(normalizar(structuredClone(x))).recebimento;
      const vales = x.comissao.vales ?? arred(numero(x.vale) + numero(x.vale2));
      const bonus = numero(x.comissao.bonus);
      const novo = arred(arred(r * para / 100) + bonus - vales);
      if (!confirm(`Semana ${x.semana || '-'}: mudar a comissão de ${x.comissao.taxa}% para ${para}%?\n\n`
        + `Salário: ${R$(x.comissao.salario)} → ${R$(novo)}`)) return;
      x.taxaManual = para;
      x.comissao = { ...x.comissao, taxa: para, voltou: para === 15, salario: novo, recebido: r, bonus, vales };
      ls.set(KEY_SALVOS, lista);
      if (st.id === x.id) { st.taxaManual = para; salvarAtual(); pintarTotais(); } // é a semana aberta: o quadro acompanha
      toast(`Semana ${x.semana || '-'}: comissão ${para}% ✓`);
      $('#btnLista').click(); // redesenha a lista
    });
    // Um toque sem querer não troca o fechamento: pergunta antes de carregar.
    row.querySelector('.salvo__abrir').addEventListener('click', () => {
      const dlg = $('#dlgCarregar');
      $('#carregarTxt').textContent = `${d} · Semana ${s.semana || '-'} — Recebimento ${R$(c.recebimento)}. `
        + 'A semana que está na tela agora fica guardada aqui nos Fechamentos salvos, para você voltar a ela quando quiser.';
      dlg.returnValue = '';
      dlg.onclose = () => {
        if (dlg.returnValue !== 'sim') return;
        // Antes de trocar, guarda a semana que estava aberta (senão ela some se nunca foi salva).
        sincronizar();
        const anterior = structuredClone(st);
        const guardou = anterior.id !== s.id && (temLancamentos(anterior) || Number(anterior.foiCobrar) > 0);
        if (guardou) guardar(anterior);
        st = normalizar(structuredClone(s));
        salvarAtual(); pintarTudo(); pintarAutoSalvo();
        $('#dlgLista').close();
        oferecerDesfazer(guardou ? 'Salvamento carregado ✓ A semana que estava aberta ficou nos Fechamentos salvos.' : 'Salvamento carregado ✓', () => {
          st = normalizar(anterior);
          salvarAtual(); pintarTudo(); pintarAutoSalvo();
        });
      };
      dlg.showModal();
    });
    row.querySelector('.item__del').addEventListener('click', () => {
      if (!confirm('Apagar este fechamento salvo?')) return;
      ls.set(KEY_SALVOS, ls.get(KEY_SALVOS, []).filter((x) => x.id !== s.id));
      row.remove();
    });
    box.appendChild(row);
  });
  $('#dlgLista').showModal();
});

/* ---------- notificações (☰ → 🔔) ---------- */
// Metas da rota e lembretes de cada dia ficam no aparelho e valem para todas as semanas.
const KEY_AVISOS = 'caixa.avisos';
const DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
function avisosCfg() {
  const a = ls.get(KEY_AVISOS, {});
  return { metaNotas: a.metaNotas ?? 25, metaValor: a.metaValor ?? 22000, lembretes: a.lembretes || {} };
}
// Quando o parcial foi lançado: guardado no lançamento; os antigos contam do fim do dia em que entraram.
const lancadoEm = (x) => x.criadoEm || (x.dia ? new Date(x.dia + 'T23:59').getTime() : Date.now());
// Pepinos parciais ainda devendo que, no momento "quando", passaram de 24 horas sem resolução.
const parciaisParados = (quando) => (st.parciais || []).filter((x) => numero(x.devendo) > 0 && quando - lancadoEm(x) >= 24 * 3600000);
const textoParcial = (l) => `${l.length} ${l.length > 1 ? 'notas parciais' : 'nota parcial'} sem resolução há mais de 24 horas · `
  + `${R$(l.reduce((t, x) => t + numero(x.devendo), 0))} devendo.`;
// Meta da rota: o que falta de notas feitas (Ab + Rp) e de valor deixado. Quinta e sexta avisam se estiver longe.
function metaRota() {
  const cfg = avisosCfg();
  const feitas = (st.feitas || []).reduce((t, f) => t + qtdFeita(f), 0);
  const faltaNotas = Math.max(0, cfg.metaNotas - feitas);
  const faltaValor = Math.max(0, arred(cfg.metaValor - soma(st.feitas || [])));
  return { faltaNotas, faltaValor,
    texto: `Faltam ${faltaNotas} ${faltaNotas === 1 ? 'nota' : 'notas'} e ${R$(faltaValor)} para ${cfg.metaNotas} notas e ${R$(cfg.metaValor)}.` };
}
const REGRAS_ROTA = [
  { dia: 4, id: 301, tipo: 'meta', icone: '🚩', titulo: 'Vamos fechar essa rota até sexta-feira', vale: (m) => m.faltaNotas > 7 && m.faltaValor > 6000 },
  { dia: 5, id: 302, tipo: 'urgente', icone: '🔥', titulo: 'Quero essa rota fechada hoje', vale: (m) => m.faltaNotas > 4 && m.faltaValor >= 3000 },
];
// Lembrete do dia e meta da rota aparecem a partir das 8h (a mesma hora em que chegam no celular).
const HORA_AVISO = 8;
function notificacoes(agora = new Date()) {
  const cfg = avisosCfg();
  const dia = isoDia(agora);
  const lista = [];
  const manha = agora.getHours() >= HORA_AVISO;
  const lembrete = (cfg.lembretes[agora.getDay()] || '').trim();
  if (lembrete && manha) lista.push({ chave: `lemb-${dia}`, tipo: 'lembrete', icone: '📌', titulo: `Lembrete de ${DIAS_SEMANA[agora.getDay()].toLowerCase()}`, texto: lembrete });
  const parados = parciaisParados(agora);
  if (parados.length) lista.push({ chave: `parc-${dia}`, tipo: 'alerta', icone: '⏰', titulo: 'Vamo receber esses parcial', texto: textoParcial(parados) });
  const m = metaRota();
  REGRAS_ROTA.forEach((r) => { if (manha && agora.getDay() === r.dia && r.vale(m)) lista.push({ ...r, chave: `rota${r.id}-${dia}`, texto: m.texto }); });
  const { dispensadas } = estadoNotif();
  return lista.filter((n) => !dispensadas.includes(n.chave));
}
// O que já foi visto (some a bolinha) e o que foi dispensado (some da lista) valem só para o dia.
const KEY_NOTIF_VISTAS = 'caixa.notifVistas';
const isoDia = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function estadoNotif() {
  const e = ls.get(KEY_NOTIF_VISTAS, {});
  return e.dia === isoDia(new Date()) ? { dia: e.dia, vistas: e.vistas || [], dispensadas: e.dispensadas || [] }
    : { dia: isoDia(new Date()), vistas: [], dispensadas: [] };
}
function marcarNotif(campo, chaves) {
  const e = estadoNotif();
  e[campo] = [...new Set([...e[campo], ...chaves])];
  ls.set(KEY_NOTIF_VISTAS, e);
}
// Bolinha no ☰ quando há notificação ainda não vista.
function pintarSino() {
  const { vistas } = estadoNotif();
  const qt = notificacoes().filter((n) => !vistas.includes(n.chave)).length;
  $('#sinoPonto').hidden = !qt;
  $('#notifQt').hidden = !qt;
  $('#notifQt').textContent = qt;
}
function pintarListaNotif() {
  const lista = notificacoes();
  const box = $('#listaNotif');
  box.innerHTML = lista.length ? '' : '<p class="vazio">Nenhuma notificação agora. Tudo em dia! ✓</p>';
  lista.forEach((n) => {
    const el = document.createElement('div');
    el.className = `notif notif--${n.tipo}`;
    el.innerHTML = `<span class="notif__icone">${n.icone}</span><div><b>${esc(n.titulo)}</b><p>${esc(n.texto)}</p></div>
      <button type="button" class="notif__fechar" aria-label="Dispensar">✕</button>`;
    el.querySelector('.notif__fechar').addEventListener('click', () => { marcarNotif('dispensadas', [n.chave]); pintarListaNotif(); pintarSino(); });
    box.appendChild(el);
  });
  // Abriu a lista: tudo o que está nela conta como visto.
  marcarNotif('vistas', lista.map((n) => n.chave));
  pintarSino();
}
function pintarNotificacoes() {
  pintarListaNotif();
  const cfg = avisosCfg();
  $('#notifDias').innerHTML = [1, 2, 3, 4, 5, 6, 0].map((d) => `<label>${DIAS_SEMANA[d]}
    <input data-lembrete="${d}" value="${esc(cfg.lembretes[d] || '')}" enterkeyhint="done" autocomplete="off" placeholder="Sem lembrete"></label>`).join('');
}
function salvarAvisos(muda) {
  const a = ls.get(KEY_AVISOS, {});
  muda(a);
  ls.set(KEY_AVISOS, a);
  pintarListaNotif(); pintarSino(); agendarDepois();
}

/* ---------- meta pessoal (☰ → 🎯) ---------- */
// Meta da rota (da empresa): Capital 22 mil e 25 notas, Município 32 mil e 30 notas. A meta pessoal é a do vendedor
// (começa igual à da rota). O app mostra quanto falta deixar e a média por nota para fechar até sexta; no sábado
// e no domingo, se ainda não fechou, recalcula para o dia.
const ROTAS = { capital: { valor: 22000, notas: 25 }, municipio: { valor: 32000, notas: 30 } };
function metaPessoal() {
  const a = ls.get(KEY_AVISOS, {});
  const cfg = avisosCfg();
  return { valor: a.pessoalValor ?? cfg.metaValor, notas: a.pessoalNotas ?? cfg.metaNotas };
}
function calculoMeta(agora = new Date()) {
  const meta = metaPessoal();
  const feitas = (st.feitas || []).reduce((t, f) => t + qtdFeita(f), 0);
  const deixado = soma(st.feitas || []);
  const faltaValor = Math.max(0, arred(meta.valor - deixado));
  const faltaNotas = Math.max(0, meta.notas - feitas);
  const dia = agora.getDay(); // 0 domingo … 6 sábado
  const prazo = dia >= 1 && dia <= 5 ? 'até sexta-feira' : dia === 6 ? 'até sábado (hoje)' : 'até domingo (hoje)';
  const dias = dia >= 1 && dia <= 5 ? 6 - dia : 1; // dias de trabalho que faltam, contando hoje
  return { meta, feitas, deixado, faltaValor, faltaNotas, prazo, dias,
    // Média por nota sem centavos e sempre para mais, no próximo valor par (as notas são preço cheio): 770,80 → 772.
    media: faltaNotas ? Math.ceil(faltaValor / faltaNotas / 2) * 2 : 0 };
}
const notasTxt = (n) => `${n} ${n === 1 ? 'nota' : 'notas'}`;
function pintarMeta() {
  const c = calculoMeta();
  const pct = (v, m) => Math.min(100, m ? Math.round((v / m) * 100) : 0);
  let frase;
  if (!c.faltaValor && !c.faltaNotas) frase = `<p class="meta-frase meta-frase--ok">🎉 Meta pessoal batida! ${R$(c.deixado)} em ${notasTxt(c.feitas)}.</p>`;
  else if (!c.faltaNotas) frase = `<p class="meta-frase">As ${notasTxt(c.meta.notas)} já estão feitas. Falta deixar <b>${R$(c.faltaValor)}</b> para fechar com ${R$(c.meta.valor)} ${c.prazo}.</p>`;
  else if (!c.faltaValor) frase = `<p class="meta-frase">O valor já passou de ${R$(c.meta.valor)}. Faltam <b>${notasTxt(c.faltaNotas)}</b> para fechar com ${notasTxt(c.meta.notas)} ${c.prazo}.</p>`;
  else {
    frase = `<p class="meta-frase">Você precisa deixar <b>${R$(c.faltaValor)}</b> e <b>${notasTxt(c.faltaNotas)}</b> pra fechar com ${R$(c.meta.valor)} e ${notasTxt(c.meta.notas)} ${c.prazo}.</p>
      <p class="meta-media">São <b>${R$(c.media)}</b> de média por nota.</p>`;
    if (c.dias > 1) frase += `<p class="muted small">Em ${c.dias} dias (contando hoje): cerca de ${R$(Math.ceil(c.faltaValor / c.dias))} e ${Math.ceil(c.faltaNotas / c.dias)} ${Math.ceil(c.faltaNotas / c.dias) === 1 ? 'nota' : 'notas'} por dia.</p>`;
  }
  const largura = (v, m) => `${pct(v, m)}%`;
  $('#metaCalc').innerHTML = `${frase}
    <div class="meta-barra"><div class="meta-barra__txt"><span>Valor deixado</span><b>${R$(c.deixado)} de ${R$(c.meta.valor)}</b></div>
      <div class="meta-barra__fundo"><div style="width:${largura(c.deixado, c.meta.valor)}"></div></div></div>
    <div class="meta-barra"><div class="meta-barra__txt"><span>Notas feitas</span><b>${c.feitas} de ${c.meta.notas}</b></div>
      <div class="meta-barra__fundo"><div style="width:${largura(c.feitas, c.meta.notas)}"></div></div></div>`;
  $('#metaResumo').textContent = c.faltaValor || c.faltaNotas ? `faltam ${R$(c.faltaValor)}` : 'batida ✓';
}
function pintarCamposMeta() {
  const m = metaPessoal();
  $('[data-pessoal="valor"]').value = brl(m.valor);
  $('[data-pessoal="notas"]').value = m.notas;
  const cfg = avisosCfg();
  const rota = Object.keys(ROTAS).find((k) => ROTAS[k].valor === cfg.metaValor && ROTAS[k].notas === cfg.metaNotas);
  $$('#metaRota input').forEach((r) => { r.checked = r.value === rota; });
}
function salvarMeta(muda) {
  const a = ls.get(KEY_AVISOS, {});
  muda(a);
  ls.set(KEY_AVISOS, a);
  pintarMeta(); pintarSino(); agendarDepois();
}
$('[data-pessoal="valor"]').addEventListener('input', (e) => salvarMeta((a) => { a.pessoalValor = numero(e.target.value); }));
$('[data-pessoal="notas"]').addEventListener('input', (e) => salvarMeta((a) => { a.pessoalNotas = Math.max(0, Math.round(numero(e.target.value))); }));
$$('#metaRota input').forEach((r) => r.addEventListener('change', () => salvarMeta((a) => {
  a.metaValor = ROTAS[r.value].valor; a.metaNotas = ROTAS[r.value].notas;
})));
$('#btnMeta').addEventListener('click', () => {
  pintarCamposMeta(); pintarMeta();
  $('#dlgLista').close();
  $('#dlgMeta').showModal();
  document.activeElement?.blur(); // abre sem campo selecionado (sem teclado)
});
$('#notifDias').addEventListener('input', (e) => {
  const d = e.target.dataset.lembrete;
  if (d !== undefined) salvarAvisos((a) => { a.lembretes = { ...(a.lembretes || {}), [d]: e.target.value }; });
});
$('#btnNotif').addEventListener('click', () => {
  pintarNotificacoes(); pintarBarra();
  $('#dlgLista').close();
  $('#dlgNotif').showModal();
});
setInterval(pintarSino, 60000); // a virada do dia e as 24 h dos parciais
document.addEventListener('visibilitychange', () => { if (!document.hidden) pintarSino(); });

/* ---------- app Android (APK feito com Capacitor, pasta caixa-android/) ---------- */
// No APK o app roda num WebView sem o Chrome: compartilhar, salvar arquivo e o botão "voltar" usam os plugins.
const Cap = window.Capacitor;
const NATIVO = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
const plugin = (nome) => (NATIVO ? Cap.Plugins?.[nome] || Cap.registerPlugin?.(nome) : null);

const blobBase64 = (blob) => new Promise((ok, erro) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1]);
  r.onerror = erro;
  r.readAsDataURL(blob);
});
async function compartilharArquivo(blob, nome) {
  const { uri } = await plugin('Filesystem').writeFile({ path: nome, data: await blobBase64(blob), directory: 'CACHE' });
  await plugin('Share').share({ title: nome, files: [uri], dialogTitle: 'Mandar ou salvar a folha' });
}

if (NATIVO) {
  document.documentElement.classList.add('is-native');
  $('#btnCaixaImprimir').hidden = true; // o WebView do Android não imprime
  // Voltar do Android: fecha a janela aberta, depois volta para a 1ª aba, depois minimiza o app.
  plugin('App')?.addListener('backButton', () => {
    const aberta = [...document.querySelectorAll('dialog[open]')].pop();
    if (aberta) { aberta.close(); return; }
    if ($('[data-tab="receb"]').hidden) { abrirAba('receb'); return; }
    plugin('App').minimizeApp();
  });
}

// Avisos na barra de notificações do celular (só no APK): agendados no Android, chegam com o app fechado.
// São refeitos a cada mudança: lembrete de cada dia às 8h, o parcial 24 h depois de lançado (depois às 9h de
// cada dia enquanto estiver devendo) e a meta da rota na quinta e na sexta às 8h.
const LN = NATIVO ? plugin('LocalNotifications') : null;
const KEY_AVISADO = 'caixa.avisado';
// isExactNotification:false: o Android entrega perto da hora sem pedir a permissão de "alarmes exatos".
const NOTIF_BASE = { channelId: 'avisos', smallIcon: 'ic_stat_caixa', iconColor: '#5b8cff', autoCancel: true, isExactNotification: false };
function proximaHora(h, base = new Date()) {
  const d = new Date(base);
  d.setHours(h, 0, 0, 0);
  if (d <= base) d.setDate(d.getDate() + 1);
  return d;
}
// Avisos no celular só durante o dia (8h às 18h): o que cairia de noite ou de madrugada passa para as 8h seguintes.
const FIM_DO_DIA = 18;
const deDia = (d) => d.getHours() >= HORA_AVISO && d.getHours() < FIM_DO_DIA;
function paraODia(d) {
  if (deDia(d)) return d;
  const r = new Date(d);
  if (r.getHours() >= FIM_DO_DIA) r.setDate(r.getDate() + 1);
  r.setHours(HORA_AVISO, 0, 0, 0);
  return r;
}
async function barraLigada() {
  try { return LN && (await LN.checkPermissions()).display === 'granted'; } catch { return false; }
}
async function agendarAvisos() {
  if (!(await barraLigada())) return;
  try {
    const { notifications: pend } = await LN.getPending();
    const nossos = pend.filter((n) => n.id >= 100 && n.id < 400).map((n) => ({ id: n.id }));
    if (nossos.length) await LN.cancel({ notifications: nossos });
    const agora = new Date();
    const cfg = avisosCfg();
    const lista = [];
    // Lembretes dos próximos 7 dias, cada um às 8h do dia dele (refeitos sempre que o app abre ou muda algo).
    for (let i = 0; i < 8; i++) {
      const at = new Date(agora);
      at.setDate(agora.getDate() + i);
      at.setHours(HORA_AVISO, 0, 0, 0);
      const txt = String(cfg.lembretes[at.getDay()] || '').trim();
      if (!txt || at <= agora) continue;
      lista.push({ ...NOTIF_BASE, id: 100 + i, title: `📌 Lembrete de ${DIAS_SEMANA[at.getDay()].toLowerCase()}`, body: txt,
        schedule: { at, allowWhileIdle: true } });
    }
    const devendo = (st.parciais || []).filter((x) => numero(x.devendo) > 0);
    if (devendo.length) {
      let at = new Date(Math.min(...devendo.map(lancadoEm)) + 24 * 3600000);
      if (at <= agora) at = proximaHora(9, agora);
      at = paraODia(at);
      lista.push({ ...NOTIF_BASE, id: 200, title: '⏰ Vamo receber esses parcial', body: textoParcial(parciaisParados(at)), schedule: { at, allowWhileIdle: true } });
    }
    // Quinta e sexta da semana do fechamento, às 8h. Se já passou das 8h do dia, avisa agora (uma vez no dia).
    const m = metaRota();
    const avisado = ls.get(KEY_AVISADO, {});
    const segunda = new Date(semanaDe(st.data).ini + 'T08:00');
    REGRAS_ROTA.forEach((r) => {
      if (!r.vale(m)) return;
      let at = new Date(segunda);
      at.setDate(segunda.getDate() + r.dia - 1);
      const dia = isoDia(at);
      let id = r.id;
      if (at <= agora) {
        if (dia !== hoje() || avisado[r.id] === dia || !deDia(agora)) return; // de noite não avisa na hora
        at = new Date(Date.now() + 3000);
        id = r.id + 100; // fora da faixa que é cancelada a cada mudança: o aviso de agora não se perde
      }
      avisado[r.id] = dia;
      lista.push({ ...NOTIF_BASE, id, title: `${r.icone} ${r.titulo}`, body: m.texto, schedule: { at, allowWhileIdle: true } });
    });
    ls.set(KEY_AVISADO, avisado);
    if (lista.length) await LN.schedule({ notifications: lista });
  } catch { /* sem permissão ou plugin indisponível: fica só dentro do app */ }
}
let agendarTimer = 0;
function agendarDepois() { if (!LN) return; clearTimeout(agendarTimer); agendarTimer = setTimeout(agendarAvisos, 1500); }
async function pintarBarra() {
  const el = $('#notifBarra');
  if (!LN) { el.hidden = true; return; }
  el.hidden = false;
  const ligada = await barraLigada();
  el.innerHTML = ligada ? '✓ Avisos na barra de notificações do celular ligados.'
    : '<button type="button" class="btn btn--primary" id="btnLigarBarra">Ligar avisos na barra do celular</button>';
  $('#btnLigarBarra')?.addEventListener('click', ligarBarra);
}
async function ligarBarra() {
  try {
    const p = await LN.requestPermissions();
    if (p.display !== 'granted') toast('Sem permissão: libere as notificações do Caixa nas configurações do celular.');
  } catch { /* nada */ }
  pintarBarra(); agendarAvisos();
}
if (LN) {
  LN.createChannel({ id: 'avisos', name: 'Avisos do caixa', description: 'Lembretes do dia, pepino parcial e meta da rota',
    importance: 4, visibility: 1, vibration: true }).catch(() => {});
  // Tocar na notificação abre a lista de notificações do app.
  LN.addListener('localNotificationActionPerformed', () => { pintarNotificacoes(); pintarBarra(); $('#dlgNotif').showModal(); });
  // Na primeira vez pede a permissão (Android 13+ pergunta ao usuário).
  if (!ls.get('caixa.barraPedida', false)) { ls.set('caixa.barraPedida', true); ligarBarra(); } else agendarDepois();
  document.addEventListener('visibilitychange', () => { if (document.hidden) agendarAvisos(); });
}

avisosProntos = true;
pintarSino();

/* ---------- relatório do dia ---------- */
// O relatório separa "do dia" e "total": notas (dia em que a foto foi lida/lançada), pepinos, antecipadas,
// notas feitas e depósitos têm o dia de cada um. O pepino parcial do relatório (quanto a cliente ficou
// devendo) é digitado dia a dia; o total soma os dias.
const REL_MONEY = ['avistaValor', 'devolValor'];

// Valor de face da nota (o TOTAL impresso), para saber quanto ainda está nas notas em branco.
// Pepino parcial: a cliente fica devendo o resto da nota com os 25% de desconto: (nota − devolução) × 0,75 − recebido.
// Ex.: nota 436, devolveu 118, não pagou nada → (436 − 118) × 0,75 = 238,50.
const devendoCalculado = (x) => Math.max(0, arred((numero(x.valorNota) - numero(x.devolucao)) * 0.75 - numero(x.valor)));
// O que a nota parcial tira das notas em branco: o valor da nota; sem ele, devolução + (recebido + devendo) ÷ 0,75.
const valorDaParcial = (x) => numero(x.valorNota)
  || arred(numero(x.devolucao) + (numero(x.valor) + numero(x.devendo)) / 0.75);
const qtdParcial = (x) => numero(x.qtd) || 1;
// Pagamentos do parcial, cada um no seu dia (o primeiro no dia do lançamento; os outros quando ela deu mais).
const partesParcial = (x) => (x.pagamentos?.length ? x.pagamentos : [{ data: x.dia, valor: numero(x.valor) }]);

// Valor da nota que sai das notas em branco. Nota de 25%: o recebido com a comissão da cliente de volta
// (recebe 75%: 426 recebidos = 568), mais o que foi devolvido ("TOTAL DE DEVOLUCOES"): 568 + 284 = 852.
// Nota de 40% e 50% (nota quitada): a cliente paga a nota cheia, então o recebido já é o valor da nota.
// O que a cliente pagou antecipado também entra (recebido + antecipado = tudo o que ela pagou da nota).
// As notas são sempre preço cheio (sem centavos): o valor é arredondado para o real inteiro.
function valorDeFace(n, lista) {
  const valor = (Number(n.valor) || 0) + (Number(n.antecipado) || 0) + (Number(n.parcialPago) || 0);
  const pago = lista === 'notas25' ? 0.75 : 1;
  const vendido = Number(n.total) > valor ? Number(n.total) : valor / pago; // TOTAL impresso, quando foi lido
  return Math.round(vendido + (Number(n.devolucao) || 0));
}

// Quanto do pepino extra foi pago no dia: pelas datas dos pagamentos da nota, ou pelo dia em que foi lançado.
function pepinoNoDia(x, dia) {
  if (x.pagamentos?.length) {
    const { ini, fim } = semanaDe(st.data);
    return arred(x.pagamentos.filter((p) => p.data === dia && p.data >= ini && p.data <= fim).reduce((t, p) => t + p.valor, 0));
  }
  return x.dia === dia ? Number(x.valor) || 0 : 0;
}

// Notas em branco (até o dia): o que foi cobrar menos as notas pagas (valor de face) e as notas com pepino parcial.
// Nota com pepino parcial sai das notas em branco e fica no parcial: o que pagou + devolução + o que ficou devendo.
function notasEmBranco(ate = () => true, semAjuste = false) {
  const pagas25 = st.notas25.filter((n) => ate(n.dia));
  const pagas4050 = st.notas4050.filter((n) => ate(n.dia));
  const parc = st.parciais.filter((x) => ate(x.dia));
  // Devolução total (Relatório › Da semana): a cliente devolveu a nota inteira, sem os 25% → sai a nota e o valor cheio.
  const devQt = parseInt(soDigitos(st.rel?.devolQt), 10) || 0;
  const devValor = numero(st.rel?.devolValor);
  const qt = Math.max(0, (Number(st.qtNotas) || 0) - pagas25.length - pagas4050.length - parc.reduce((t, x) => t + qtdParcial(x), 0) - devQt);
  const valor = Math.max(0, arred(st.foiCobrar - (pagas25.reduce((t, n) => t + valorDeFace(n, 'notas25'), 0)
    + pagas4050.reduce((t, n) => t + valorDeFace(n, 'notas4050'), 0))
    - parc.reduce((t, x) => t + valorDaParcial(x), 0) - devValor));
  // Correção feita no Relatório (o valor do sistema não batia): a diferença vale do dia da correção em diante.
  const aj = st.brancoAjuste;
  if (!semAjuste && aj && Number(aj.dif) && ate(aj.dia)) return { qt, valor: Math.max(0, arred(valor + Number(aj.dif))) };
  return { qt, valor };
}
// Pepinos da folha: o digitado + os pepinos parciais (quantidade e o que ficou devendo) + as notas em branco
// (no valor, a nota em branco entra sem os 25%: valor da nota × 0,75).
function pepinosDaSemana() {
  const b = notasEmBranco();
  const parcQt = st.parciais.reduce((t, x) => t + qtdParcial(x), 0);
  const parcDevendo = st.parciais.reduce((t, x) => t + numero(x.devendo), 0);
  return {
    pinos: (parseInt(soDigitos(st.pinos), 10) || 0) + parcQt + b.qt,
    valor: arred(numero(st.valorPepinos) + parcDevendo + b.valor * 0.75),
  };
}

function relatorio(dia) {
  const c = calcular();
  const g = ls.get(KEY_REL, {});
  const rel = st.rel || {};

  // Os totais contam só até o dia do relatório: o relatório de ontem mostra o total de ontem.
  // (Itens sem dia, de versões antigas, contam em todos.)
  const ate = (d) => !d || d <= dia;
  const qtFeitas = (l) => l.reduce((t, f) => t + qtdFeita(f), 0);
  const somaK = (l, k) => l.reduce((t, f) => t + numero(f[k]), 0);
  // Pepino extra até o dia: pelos pagamentos da semana até o dia, ou pelo dia em que foi lançado.
  const pepinoAte = (x) => {
    if (!x.pagamentos?.length) return ate(x.dia) ? Number(x.valor) || 0 : 0;
    const { ini, fim } = semanaDe(st.data);
    return arred(x.pagamentos.filter((p) => p.data >= ini && p.data <= fim && p.data <= dia).reduce((t, p) => t + p.valor, 0));
  };

  const n25 = st.notas25.filter((n) => n.dia === dia);
  const n4050 = st.notas4050.filter((n) => n.dia === dia);
  const pagas25 = st.notas25.filter((n) => ate(n.dia));
  const pagas4050 = st.notas4050.filter((n) => ate(n.dia));
  const pagas = [...pagas25, ...pagas4050];
  // Notas antecipadas por dia: o lançamento original no dia dele e cada acréscimo no dia em que foi feito.
  const antecPartes = st.antecipadas.flatMap((a) => {
    const ac = a.acrescimos || [];
    return [{ dia: a.dia, valor: arred(numero(a.valor) - ac.reduce((t, x) => t + numero(x.valor), 0)) }, ...ac.map((x) => ({ dia: x.data, valor: x.valor }))];
  });
  const antecDia = antecPartes.filter((a) => a.dia === dia);
  const antecTotal = st.antecipadas.filter((a) => Number(a.valor) > 0 && ate(a.dia));
  const antecTotalValor = soma(antecPartes.filter((a) => ate(a.dia)));
  // Notas feitas por dia: o lançamento original no dia dele e cada acréscimo no dia em que foi feito.
  const parcelas = st.feitas.flatMap((f) => {
    const ac = f.acrescimos || [];
    const base = { data: f.data, qtd: f.qtd, ab: numero(f.ab) - ac.reduce((t, a) => t + numero(a.ab), 0),
      rp: numero(f.rp) - ac.reduce((t, a) => t + numero(a.rp), 0), valor: arred(numero(f.valor) - ac.reduce((t, a) => t + numero(a.valor), 0)) };
    return [base, ...ac];
  });
  const feitasDia = parcelas.filter((f) => f.data === dia);
  const feitasTotal = parcelas.filter((f) => ate(f.data));
  const pepDia = st.extras.map((x) => pepinoNoDia(x, dia)).filter((v) => v > 0);
  const pepTotal = st.extras.map(pepinoAte).filter((v) => v > 0);
  // Pepino parcial: no relatório vai o que as clientes ficaram devendo; o recebido entra no "Recebido".
  const parcDia = st.parciais.filter((x) => x.dia === dia);
  const parcAte = st.parciais.filter((x) => ate(x.dia));
  const partesParc = st.parciais.flatMap(partesParcial);
  const parcPagoDia = arred(partesParc.filter((p) => p.data === dia).reduce((t, p) => t + numero(p.valor), 0));
  const parcPagoTotal = arred(partesParc.filter((p) => ate(p.data)).reduce((t, p) => t + numero(p.valor), 0));
  const parcQtd = (l) => l.reduce((t, x) => t + qtdParcial(x), 0);
  // Notas que vieram de um parcial: o que foi pago no parcial conta no dia do parcial.
  const doParcial = [...st.notas25, ...st.notas4050].filter((n) => numero(n.parcialPago) > 0);
  const partesDoParcial = doParcial.flatMap((n) => n.parcialPartes?.length ? n.parcialPartes : [{ data: n.parcialDia, valor: numero(n.parcialPago) }]);
  const doParcialDia = partesDoParcial.filter((p) => p.data === dia).reduce((t, p) => t + numero(p.valor), 0);
  const doParcialAte = partesDoParcial.filter((p) => ate(p.data)).reduce((t, p) => t + numero(p.valor), 0);
  const recebidoDia = arred(soma(n25) + soma(n4050) + pepDia.reduce((t, v) => t + v, 0)
    + soma(antecDia) + parcPagoDia + doParcialDia);
  const recebidoTotal = arred(soma(pagas) + pepTotal.reduce((t, v) => t + v, 0) + antecTotalValor + parcPagoTotal + doParcialAte);
  const { qt: emBrancoQt, valor: emBrancoValor } = notasEmBranco(ate);
  const depDia = st.depositos.filter((d) => d.data === dia);
  const depAte = st.depositos.filter((d) => ate(d.data));
  const depTotal = soma(depAte);

  const qt = (n) => String(Math.round(Number(n) || 0)).padStart(2, '0');
  const vl = (v) => (Number(v) ? brl(v) : '00');
  const tx = (v) => String(v ?? '').trim();
  const dataBr = dia ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}` : '';
  const semana = soDigitos(st.semana);
  return [
    `Nome: ${tx(st.nome)}`,
    `Placa: ${tx(g.placa)}`,
    `Modelo: ${tx(g.modelo)}`,
    `Locadora: ${tx(g.locadora)}`,
    `Km : ${tx(g.km)}`,
    `Supervisor : ${tx(g.supervisor)}`,
    ' ',
    `Semana do mês: ${semana ? semana + '°' : ''}`,
    `Cidade : ${tx(st.cidade)}`,
    `Data : ${dataBr}`,
    '',
    `Valor a cobrar: ${vl(st.foiCobrar)}`,
    `Notas: ${qt(st.qtNotas)}`,
    'Vlr Max pepino ',
    `5% ${vl(c.vPep5)}`,
    '',
    `Nt Pg do dia : ${qt(n25.length + n4050.length)}`,
    `25%: ${qt(n25.length)}`,
    `40%: ${qt(n4050.length)}`,
    `Nt pg total: ${qt(pagas.length)}`,
    '',
    `Nt antecipada: ${qt(antecTotal.length)}`,
    `Valor: ${vl(antecTotalValor)}`,
    `Nt avista: ${qt(rel.avistaQt)}`,
    `Valor: ${vl(rel.avistaValor)}`,
    '',
    `Recebido dia: ${vl(recebidoDia)}`,
    `Recebido total: ${vl(recebidoTotal)}`,
    '',
    `Nt parcial dia: ${qt(parcQtd(parcDia))}`,
    `Valor: ${vl(somaK(parcDia, 'devendo'))}`,
    `Nt parcial total: ${qt(parcQtd(parcAte))}`,
    `Valor : ${vl(somaK(parcAte, 'devendo'))}`,
    '',
    `Notas em branco: ${qt(emBrancoQt)}`,
    `Valor: ${vl(emBrancoValor)}`,
    '',
    `Nts feita dia: ${qt(qtFeitas(feitasDia))}`,
    `Ab: ${qt(somaK(feitasDia, 'ab'))} Rp: ${qt(somaK(feitasDia, 'rp'))}`,
    `Valor: ${vl(soma(feitasDia))}`,
    `Notas feitas total: ${qt(qtFeitas(feitasTotal))}`,
    `Valor: ${vl(soma(feitasTotal))}`,
    '',
    `Nt extra resolvido dia: ${qt(pepDia.length)}`,
    `Valor : ${vl(pepDia.reduce((t, v) => t + v, 0))}`,
    `Total resolvido: ${qt(pepTotal.length)}`,
    `Valor: ${vl(pepTotal.reduce((t, v) => t + v, 0))}`,
    '',
    `Devolu total de produts: ${qt(rel.devolQt)}`,
    `Valor: ${vl(rel.devolValor)}`,
    '',
    `Depósito dia: ${vl(soma(depDia.filter((d) => d.onde !== 'pix')))}`,
    // Pix soma a semana toda até o dia (feito em dias diferentes, entra tudo); também está no Deposito total.
    `Transferencia: ${vl(soma(depAte.filter((d) => d.onde === 'pix')))}`,
    `Deposito total: ${vl(depTotal)}`,
    // Em mãos: recebido até o dia, menos as despesas da semana e o que já foi depositado.
    `Valor em mãos: ${vl(arred(recebidoTotal - c.despesas - depTotal))}`,
  ].join('\n');
}

const relDia = () => $('#relData').value || hoje();
// Card "Notas em branco" do Relatório: mostra o valor do app no dia escolhido e a correção, se tiver.
function ateDia(dia) { return (d) => !d || d <= dia; }
function pintarBranco() {
  if (!$('#brancoApp')) return;
  const dia = relDia();
  const b = notasEmBranco(ateDia(dia));
  $('#brancoApp').textContent = licencaOk() ? R$(b.valor) : '—';
  const aj = st.brancoAjuste;
  const tem = aj && Number(aj.dif);
  $('#btnBrancoDesfazer').hidden = !tem;
  $('#brancoInfo').textContent = tem
    ? `Corrigido a partir de ${fmtDia(aj.dia)}: ${aj.dif > 0 ? '+' : '−'} ${R$(Math.abs(aj.dif))} nas notas em branco `
      + `(${aj.dif > 0 ? '+' : '−'} ${R$(Math.abs(arred(aj.dif * 0.75)))} no Valor dos pepinos).`
    : `${b.qt} nota(s) em branco no app até ${fmtDia(dia)}.`;
}
$('#btnBrancoCorrigir').addEventListener('click', () => {
  const v = numero($('#brancoSistema').value);
  if (!$('#brancoSistema').value.trim()) { toast('Digite o valor das notas em branco do sistema.'); return; }
  const dia = relDia();
  const base = notasEmBranco(ateDia(dia), true).valor;
  const dif = arred(v - base);
  if (dif) st.brancoAjuste = { dif, dia }; else delete st.brancoAjuste;
  $('#brancoSistema').value = '';
  salvarAtual(); pintarTotais(); pintarRelatorio();
  toast(dif ? `Notas em branco corrigidas para ${R$(v)}.` : 'O valor já batia: nada mudou.');
});
$('#btnBrancoDesfazer').addEventListener('click', () => {
  delete st.brancoAjuste;
  salvarAtual(); pintarTotais(); pintarRelatorio();
  toast('Correção desfeita: notas em branco voltaram ao valor do app.');
});
$('#brancoSistema').addEventListener('blur', (e) => { if (e.target.value.trim()) e.target.value = brl(numero(e.target.value)); });
// Atualização de KM: data de hoje (muda sozinha), nome, veículo, placa, Km e locadora (os mesmos do "Carro e supervisor").
function textoKm() {
  const g = ls.get(KEY_REL, {});
  const [a, m, d] = hoje().split('-');
  return ['ATUALIZAÇÃO DE KM.', '', `${d}/${m}/${a.slice(2)}`, '',
    `NOME: ${g.nomeKm || st.nome || ''}`, '', `VEÍCULO: ${g.modelo || ''}`, '', `PLACA: ${g.placa || ''}`, '',
    `KM: ${g.km || ''}`, '', `LOCADORA: ${g.locadora || ''}`].join('\n');
}
function pintarKmCard() {
  if (!$('#kmTexto')) return;
  const g = ls.get(KEY_REL, {});
  $('#kmTexto').textContent = textoKm();
  $('#kmResumo').textContent = g.km ? `${g.km} km` : '';
  // Os campos repetidos (aqui e em "Carro e supervisor") ficam iguais, menos o que está sendo digitado.
  $$('[data-rg]').forEach((el) => {
    if (el === document.activeElement) return;
    el.value = (el.dataset.rg === 'nomeKm' ? (g.nomeKm ?? st.nome) : g[el.dataset.rg]) ?? '';
  });
}
$('#btnKmEditar').addEventListener('click', () => {
  const c = $('#kmCampos');
  c.hidden = !c.hidden;
  $('#btnKmEditar').textContent = c.hidden ? '✏️ Editar' : '✓ Pronto';
});
$('#btnKmCopiar').addEventListener('click', async () => toast((await copiar(textoKm())) ? 'Atualização de KM copiada ✓' : 'Não deu para copiar.'));
$('#btnKmMandar').addEventListener('click', () => compartilhar(textoKm(), 'Atualização de KM'));
function pintarRelatorio() {
  pintarBranco();
  pintarKmCard();
  const pre = $('#relTexto');
  if (pre) pre.textContent = licencaOk() ? relatorio(relDia()) : '🔒 Licença vencida: o relatório fica travado até a licença ser renovada.';
}
function pintarCamposRel() {
  const g = ls.get(KEY_REL, {});
  $$('[data-rg]').forEach((el) => { el.value = g[el.dataset.rg] ?? ''; });
  $$('[data-rs]').forEach((el) => {
    const v = (st.rel || {})[el.dataset.rs];
    el.value = REL_MONEY.includes(el.dataset.rs) ? (v ? brl(v) : '') : (v ?? '');
  });
}
$('#relData').value = hoje();
$('#relData').addEventListener('change', () => { pintarCamposRel(); pintarRelatorio(); });
$$('[data-rg]').forEach((el) => el.addEventListener('input', () => {
  const g = ls.get(KEY_REL, {});
  g[el.dataset.rg] = el.value;
  ls.set(KEY_REL, g);
  pintarRelatorio();
}));
$$('[data-rs]').forEach((el) => {
  const k = el.dataset.rs;
  el.addEventListener('input', () => {
    st.rel ||= {};
    st.rel[k] = REL_MONEY.includes(k) ? numero(el.value) : el.value;
    salvarAtual(); pintarRelatorio();
    if (k === 'devolQt' || k === 'devolValor') pintarTotais(); // mexe nas notas em branco (pinos e salário)
  });
  if (REL_MONEY.includes(k)) el.addEventListener('blur', () => { el.value = st.rel?.[k] ? brl(st.rel[k]) : ''; });
});
// Lançar um pepino parcial no dia do relatório: valor da nota, recebido e devolução. O que ficou devendo
// é calculado com os 25% e aparece discreto no canto.
const campoParc = (k) => $(`[data-parc="${k}"]`);
const lerParc = () => ({ ...Object.fromEntries(['valorNota', 'valor', 'devolucao'].map((k) => [k, numero(campoParc(k).value)])),
  cliente: campoParc('cliente').value.trim().replace(/\s+/g, ' ') });
function previaDevendo() {
  const x = lerParc();
  $('#parcDevendo').textContent = x.valorNota ? `ficou devendo ${R$(devendoCalculado(x))}` : '';
}
['valorNota', 'valor', 'devolucao'].forEach((k) => campoParc(k).addEventListener('input', previaDevendo));
$('#btnLancarParcial').addEventListener('click', () => {
  const x = { id: uid(), dia: relDia(), criadoEm: Date.now(), ...lerParc() };
  if (!(x.valorNota > 0)) { toast('Digite o valor da nota.'); return; }
  x.devendo = devendoCalculado(x);
  st.parciais.push(x);
  ['cliente', 'valorNota', 'valor', 'devolucao'].forEach((k) => { campoParc(k).value = ''; });
  previaDevendo();
  document.activeElement?.blur();
  abrirLista('parciais');
  salvarAtual(); pintarLista('parciais'); pintarTotais();
  // Como nas outras listas: a tela desce até o lançamento novo.
  const ult = [...$$('[data-lista="parciais"] .item')].pop();
  if (ult) mostrarNoMeio(ult);
  toast(`Parcial lançado ✓ Ficou devendo ${R$(x.devendo)}.`);
});

async function copiar(txt) {
  try { await navigator.clipboard.writeText(txt); return true; } catch {
    const t = document.createElement('textarea');
    t.value = txt; document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy'); t.remove();
    return ok;
  }
}
$('#btnRelCopiar').addEventListener('click', async () => {
  if (!exigirLicenca()) return;
  toast((await copiar(relatorio(relDia()))) ? 'Relatório copiado ✓ Cole no WhatsApp.' : 'Não deu para copiar.');
});
$('#btnRelEnviar').addEventListener('click', () => exigirLicenca() && compartilhar(relatorio(relDia()), 'Mandar relatório'));

/* ---------- resumo para WhatsApp ---------- */
function resumo() {
  const c = calcular();
  const d = st.data ? new Date(st.data + 'T12:00').toLocaleDateString('pt-BR') : '';
  const L = [];
  L.push(`*CAIXA — ${st.nome || ''}*`, `${st.cidade || ''} · ${d} · Semana ${st.semana || '-'}`, '');
  L.push(`Foi cobrar: ${R$(st.foiCobrar)} (${st.qtNotas || 0} notas)`);
  L.push(`V. pep. 5%: ${R$(c.vPep5)}`);
  const pep = pepinosDaSemana();
  L.push(`Notas deixadas: ${st.qtNotasDeixadas || 0} · Pinos: ${pep.pinos}`);
  L.push(`Antecipados: ${R$(st.antecipados)}`);
  if (pep.valor) L.push(`Valor dos pepinos: ${R$(pep.valor)}`);
  if (st.pepinoParcial) L.push(`Pepino parcial: ${R$(st.pepinoParcial)}`);
  L.push('', `Notas 25%: ${R$(c.notas25)} (${st.notas25.length})`, `Notas 40% e 50%: ${R$(c.notas4050)} (${st.notas4050.length})`);
  L.push(`Pepino extra: ${R$(c.extras)}`);
  st.extras.forEach((x) => L.push(`  • ${x.numero || ''} ${x.cidade || ''} ${x.vendedora || ''} — ${R$(x.valor)}`));
  L.push('', `*Recebimento: ${R$(c.recebimento)}*`, '');
  L.push('*Despesas*');
  const vales = [st.vale, st.vale2].filter((v) => Number(v));
  if (vales.length) L.push(`Vale adiantado: ${vales.map(R$).join(' / ')}`);
  DESPESAS.filter((k) => k !== 'vale' && k !== 'vale2').forEach((k) => { if (st[k]) L.push(`${NOMES[k]}: ${R$(st[k])}`); });
  st.pila.forEach((o) => L.push(`Pila — ${o.tipo || 'despesa'}: ${R$(o.valor)}`));
  st.outros.forEach((o) => L.push(`Outros: ${o.desc || ''} ${R$(o.valor)}`));
  st.obs.forEach((o) => L.push(`OBS: ${o.desc || ''} ${R$(o.valor)}`));
  L.push(`*Total de despesas: ${R$(c.despesas)}*`, '');
  L.push(`Total para depositar: ${R$(c.aDepositar)}`);
  st.depositos.forEach((d) => L.push(`${ONDE[d.onde]}: ${R$(d.valor)}`));
  L.push(c.falta === 0 ? '*✓ Tudo depositado*' : c.falta > 0 ? `*Falta depositar: ${R$(c.falta)}*` : `*Depositou a mais: ${R$(-c.falta)}*`);
  L.push('', `Valor deixado (vendas da semana): ${R$(st.valorDeixado)}`);
  return L.join('\n');
}

async function compartilhar(txt, titulo) {
  if (NATIVO) {
    try { await plugin('Share').share({ text: txt, dialogTitle: titulo }); } catch { /* cancelou */ }
    return;
  }
  if (navigator.share) {
    try { await navigator.share({ text: txt }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
}
$('#btnWhats').addEventListener('click', () => exigirLicenca() && compartilhar(resumo(), 'Mandar resumo'));

/* ---------- impressão no formato da folha ---------- */
/* ---------- gerar a folha CAIXA da semana (imagem igual à folha impressa) ---------- */
const vazioOu = (v) => (Number(v) ? brl(v) : '');

function dadosCaixa() {
  const c = calcular();
  const d = st.data ? new Date(st.data + 'T12:00').toLocaleDateString('pt-BR') : '';
  const comValor = (desc, v) => `${desc} (${brl(v)})`.trim();
  // Semanal do pila, com ou sem o nome junto (ex.: "Semanal", "Semanal Francisco", "Salário João").
  const ehSemanal = (o) => /^(semanal|sal[aá]rio)\b/i.test((o.tipo || '').trim());
  const semanal = st.pila.filter(ehSemanal);
  const pilaResto = st.pila.filter((o) => !ehSemanal(o));
  const outros = [
    ...(st.salario ? [comValor('Salário', st.salario)] : []),
    // Pila (almoço, hotel…) vai somada numa linha só; o semanal fica separado. Escritos como no OBS: "410,00 (Despesa pila)".
    // Cada semanal na sua linha, com o nome que foi escrito: "350,00 (Semanal Francisco)".
    ...semanal.filter((o) => Number(o.valor)).map((o) => `${brl(o.valor)} (${(o.tipo || 'Semanal').trim()})`),
    ...(soma(pilaResto) ? [`${brl(soma(pilaResto))} (Despesa pila)`] : []),
    ...st.outros.filter((o) => o.valor).map((o) => comValor(o.desc || 'Outros', o.valor)),
  ];
  // Na folha o OBS é escrito "4.000,00 (Fernando)".
  const obs = st.obs.filter((o) => o.valor).map((o) => `${brl(o.valor)}${o.desc ? ` (${o.desc})` : ''}`);
  // Depósito na folha: cada tipo no seu campo, com o que foi lançado nele (empresa espécie, banco/TED, Pix).
  // O que ainda falta depositar entra no campo da semana (pagamento → empresa; outras → banco),
  // então sem nada lançado o total fica todo num campo só, como antes.
  const dep = { empresa: c.depEspecie, banco: c.depBanco, pix: c.depPix };
  if (c.falta > 0) dep[tipoDeposito(st)] = arred(dep[tipoDeposito(st)] + c.falta);
  // E no OBS continua o aviso do que ainda falta depositar.
  if (c.falta > 0) obs.push(`Falta depositar ${brl(c.falta)}`);
  if (c.falta < 0) obs.push(`Depositou a mais ${brl(-c.falta)}`);
  const pep = pepinosDaSemana();
  return {
    nome: st.nome, cidade: st.cidade, data: d, semana: st.semana, foiCobrar: vazioOu(st.foiCobrar),
    qtNotas: st.qtNotas, vPep5: vazioOu(c.vPep5),
    antecipados: vazioOu(st.antecipados), qtNotasDeixadas: st.qtNotasDeixadas, pinos: pep.pinos ? String(pep.pinos) : '',
    valorPepinos: vazioOu(pep.valor), pepinoParcial: vazioOu(st.pepinoParcial),
    notas25: vazioOu(c.notas25), notas4050: vazioOu(c.notas4050), pepinoExtra: vazioOu(c.extras),
    recebimento: vazioOu(c.recebimento), depEspecie: vazioOu(dep.empresa), depPix: vazioOu(dep.pix),
    depBanco: vazioOu(dep.banco), vale: [st.vale, st.vale2].filter((v) => Number(v)).map(brl).join(' / '), ajuda: vazioOu(st.ajuda), mecanica: vazioOu(st.mecanica),
    despSupervisor: vazioOu(st.despSupervisor), excedido: vazioOu(st.excedido), valorDeixado: vazioOu(st.valorDeixado),
    assinatura: st.assinatura, outros, obs,
    extras: st.extras.map((x) => ({ numero: x.numero || '', cidade: x.cidade || '', valor: vazioOu(x.valor), vendedora: x.vendedora || '' })),
  };
}

// O que ainda pode estar faltando antes de fechar a semana (só avisa, não impede).
function pendencias() {
  const c = calcular();
  const p = [];
  p.push(`Confira se o Recebimento do app (${R$(c.recebimento)}) está batendo com o recebimento do sistema.`);
  if (!st.semana) p.push('A semana não está preenchida.');
  if (c.falta > 0) p.push(`Ainda falta depositar ${R$(c.falta)}.`);
  if (c.falta < 0) p.push(`Os depósitos passaram ${R$(-c.falta)} do que tinha para depositar.`);
  if (!st.valorDeixado) p.push('O valor deixado está vazio: lance as Notas feitas (aba Recebimento).');
  const conferir = Object.keys(LISTAS).reduce((t, k) => t + st[k].filter((i) => i.conferir).length, 0);
  if (conferir) p.push(`${conferir} item(ns) lido(s) pela foto ainda marcado(s) em amarelo para conferir.`);
  return p;
}

const nomeArquivo = () => `caixa-${(st.nome || 'vendedor').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-semana-${soDigitos(st.semana) || 'x'}.png`;
let imagemCaixa = null;

$('#btnGerar').addEventListener('click', async () => {
  if (!exigirLicenca()) return;
  carregando(true);
  progressoSimulado('Gerando a folha do caixa…');
  try {
    imagemCaixa = await desenharCaixa(dadosCaixa());
    const url = URL.createObjectURL(imagemCaixa);
    const img = $('#caixaImg');
    if (img.src) URL.revokeObjectURL(img.src);
    img.src = url;
    const pend = pendencias();
    $('#caixaAvisos').hidden = !pend.length;
    $('#caixaAvisos').innerHTML = pend.length ? '<b>Antes de entregar, confira:</b><ul>' + pend.map((t) => `<li>${esc(t)}</li>`).join('') + '</ul>' : '';
    $('#dlgCaixa').showModal();
  } catch (e) {
    console.error(e);
    toast('Não deu para gerar a folha.');
  } finally {
    carregando(false);
  }
});

$('#btnCaixaEnviar').addEventListener('click', async () => {
  if (!imagemCaixa) return;
  const nome = nomeArquivo();
  try {
    if (NATIVO) { await compartilharArquivo(imagemCaixa, nome); return; }
    const arq = new File([imagemCaixa], nome, { type: 'image/png' });
    if (navigator.canShare?.({ files: [arq] })) { await navigator.share({ files: [arq], title: nome }); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(imagemCaixa);
    a.download = nome;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) {
    if (e?.name !== 'AbortError' && !/cancel/i.test(String(e?.message))) toast('Não deu para enviar a imagem.');
  }
});

// Aviso rápido e discreto no meio da tela: "✓ Salva".
function avisoSalvo() {
  const el = $('#salvo');
  // Janela aberta (showModal) fica numa camada acima de tudo: o aviso precisa estar dentro dela para aparecer.
  (document.querySelector('dialog[open]') || document.body).appendChild(el);
  el.classList.remove('show');
  void el.offsetWidth; // reinicia a animação se salvar duas vezes seguidas
  el.classList.add('show');
}

// Salvar a imagem da folha: no app Android vai para a galeria (pasta Imagens/Caixa); no site, baixa o arquivo.
$('#btnCaixaGaleria').addEventListener('click', async () => {
  if (!imagemCaixa) return;
  const nome = nomeArquivo();
  try {
    if (NATIVO) {
      const r = await plugin('CaixaNative').salvarNaGaleria({ data: await blobBase64(imagemCaixa), nome });
      avisoSalvo();
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(imagemCaixa);
    a.download = nome;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    avisoSalvo();
  } catch (e) {
    toast('Não deu para salvar: ' + (e?.message || 'erro'));
  }
});

$('#btnCaixaImprimir').addEventListener('click', () => {
  $('#folha').innerHTML = `<img src="${$('#caixaImg').src}" alt="">`;
  print();
});

/* ---------- início ---------- */
// Introdução: some sozinha no fim da animação (CSS); um toque pula. Depois sai da página.
const intro = $('#intro');
if (intro) {
  const tirar = () => intro.remove();
  intro.addEventListener('click', () => { intro.classList.add('pular'); setTimeout(tirar, 320); });
  intro.addEventListener('animationend', (e) => { if (e.target === intro) tirar(); });
}
pintarTudo();

// A data acompanha o calendário: ao abrir, ao voltar para o app e na virada do dia. Mudada à mão, vale só
// naquele dia. Numa semana nova a data não pula sozinha (os pepinos são da semana da folha): avisa para
// começar o fechamento novo.
let ultimoHoje = hoje(), avisouSemanaNova = '';
function dataDeHoje() {
  const h = hoje();
  pintarDiaLanc();
  if ($('#relData').value === ultimoHoje && h !== ultimoHoje) { $('#relData').value = h; pintarCamposRel(); }
  ultimoHoje = h;
  if (!st.data || st.data === h || st.dataManualEm === h) { pintarRelatorio(); return; }
  const { ini, fim } = semanaDe(st.data);
  if (h < ini || h > fim) {
    if (avisouSemanaNova !== h && temLancamentos(st)) {
      avisouSemanaNova = h;
      toast('Começou uma semana nova: toque em 🗓 Iniciar nova semana, no alto da aba Recebimento.');
    }
    return;
  }
  st.data = h;
  salvarAtual(); pintarCampos(); pintarTotais();
}
dataDeHoje();
setInterval(dataDeHoje, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) dataDeHoje(); else guardarPosicao(); });

// Puxar para atualizar: no topo da tela, arrastar para baixo e soltar atualiza a tela sem recarregar a página
// (recarregar fazia tudo sumir e voltar): relê o que está salvo, confere a data, a licença e se tem versão nova.
const puxar = $('#puxar');
const LIMITE = 70;
let puxarY0 = null, puxado = 0;
const podePuxar = () => scrollY <= 0 && !document.querySelector('dialog[open]') && $('#carregando').hidden
  && !$('#intro') && !document.documentElement.classList.contains('digitando');
function soltarPuxar() {
  puxado = 0;
  puxar.classList.remove('pronto');
  puxar.style.transform = '';
  puxar.hidden = true;
}
addEventListener('touchstart', (e) => {
  puxarY0 = e.touches.length === 1 && podePuxar() ? e.touches[0].clientY : null;
}, { passive: true });
addEventListener('touchmove', (e) => {
  if (puxarY0 === null) return;
  const d = e.touches[0].clientY - puxarY0;
  if (d <= 0 || scrollY > 0) { soltarPuxar(); return; }
  puxado = Math.min(d * 0.5, 110);
  puxar.hidden = false;
  puxar.classList.toggle('pronto', puxado >= LIMITE);
  puxar.style.transform = `translate(-50%, ${puxado}px) rotate(${puxado * 4}deg)`;
}, { passive: true });
addEventListener('touchend', () => {
  if (puxarY0 === null) return;
  puxarY0 = null;
  if (puxado < LIMITE) { soltarPuxar(); return; }
  puxar.classList.add('girando');
  puxar.style.transform = `translate(-50%, ${LIMITE}px)`;
  salvarAtual();
  setTimeout(() => {
    st = normalizar(ls.get(KEY_ATUAL, null) || st);
    dataDeHoje();
    pintarTudo();
    pintarLicenca();
    atualizarLicenca();
    verificarAtualizacao();
    // A bolinha sobe de volta suave.
    puxar.classList.remove('girando', 'pronto');
    puxar.classList.add('voltando');
    puxar.style.transform = '';
    setTimeout(() => { puxar.classList.remove('voltando'); puxar.hidden = true; }, 260);
  }, 550);
});
try { abrirAba(sessionStorage.getItem('caixa.aba') || 'receb'); } catch { abrirAba('receb'); }
// No APK os arquivos já estão dentro do app; o service worker é só para o site.
/* ---------- Licença por celular (código fixo do aparelho + validade assinada pelo servidor) ---------- */
// O servidor (Cloudflare) diz até quando este celular está pago e assina a resposta; o app confere a assinatura com
// a chave pública (CAIXA_LICENCA.pub). Sem internet vale a última validade guardada, mais 2 dias de folga. Vencida (ou
// bloqueada pelo dono), os cálculos ficam travados. Sem CAIXA_LICENCA (licenca-config.js vazio) não há trava.
// (Só funções e var: pintarTotais chama licencaOk antes desta parte do arquivo rodar.)
var KEY_LIC = 'caixa.licenca'; // eslint-disable-line no-var
var FOLGA_LIC = 2 * 86400000; // eslint-disable-line no-var
function licCfg() { const c = window.CAIXA_LICENCA; return c && c.url && c.pub ? c : null; }
function b64urlBytes(s) {
  const b = atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (ch) => ch.charCodeAt(0));
}
// Confere a licença assinada; devolve { ate, emitido } ou null.
function lerLicenca(token, codigo) {
  const cfg = licCfg();
  if (!cfg || !token || !window.nacl) return null;
  try {
    const [m, sig] = String(token).split('.');
    const msg = b64urlBytes(m);
    if (!window.nacl.sign.detached.verify(msg, b64urlBytes(sig), b64urlBytes(cfg.pub))) return null;
    const [cod, ate, emitido] = new TextDecoder().decode(msg).split('|');
    if (cod !== codigo) return null;
    return { ate: Number(ate) || 0, emitido: Number(emitido) || 0 };
  } catch { return null; }
}
// Situação da licença: { ativa, ok, motivo, ate, codigo }.
function licencaEstado() {
  if (!licCfg()) return { ativa: false, ok: true };
  const l = ls.get(KEY_LIC, {});
  if (!l.codigo) return { ativa: true, ok: false, motivo: 'verificando' };
  const v = lerLicenca(l.token, l.codigo);
  const agora = Date.now();
  // Relógio atrasado de propósito (para esticar a validade): mais de 2 h antes do último horário visto.
  if (l.visto && agora < l.visto - 2 * 3600000) return { ativa: true, ok: false, motivo: 'relogio', codigo: l.codigo };
  if (!v) return { ativa: true, ok: false, motivo: l.token ? 'invalida' : 'sem', codigo: l.codigo };
  if (l.bloqueado) return { ativa: true, ok: false, motivo: 'bloqueado', codigo: l.codigo, ate: v.ate };
  if (!v.ate) return { ativa: true, ok: false, motivo: 'sem', codigo: l.codigo };
  if (agora > v.ate + FOLGA_LIC) return { ativa: true, ok: false, motivo: 'vencida', codigo: l.codigo, ate: v.ate };
  return { ativa: true, ok: true, codigo: l.codigo, ate: v.ate };
}
function licencaOk() { return licencaEstado().ok; }
function exigirLicenca() {
  if (licencaOk()) return true;
  toast('🔒 Licença vencida: fale com o responsável para renovar.');
  abrirLicenca();
  return false;
}
// Código fixo do aparelho (8 letras/números) a partir do identificador do Android.
async function codigoDoAparelho() {
  const l = ls.get(KEY_LIC, {});
  if (l.codigo) return l.codigo;
  let id = null;
  try { id = (await plugin('Device')?.getId())?.identifier || null; } catch { /* sem o plugin */ }
  if (!id) { // navegador: identificador guardado no próprio aparelho
    id = ls.get('caixa.aparelho', null);
    if (!id) { id = uid() + uid(); ls.set('caixa.aparelho', id); }
  }
  const h = window.nacl.hash(new TextEncoder().encode('caixa:' + id));
  const ALF = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 8; i++) c += ALF[h[i] % 32];
  const codigo = `${c.slice(0, 4)}-${c.slice(4)}`;
  ls.set(KEY_LIC, { ...ls.get(KEY_LIC, {}), codigo });
  return codigo;
}
var licBuscando = false; // eslint-disable-line no-var
async function atualizarLicenca(avisar = false) {
  const cfg = licCfg();
  if (!cfg || licBuscando) return;
  licBuscando = true;
  try {
    const codigo = await codigoDoAparelho();
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 10000);
    const q = new URLSearchParams({ c: codigo, n: st.nome || '', p: NATIVO ? 'android' : 'web' });
    const r = await fetch(`${cfg.url.replace(/\/$/, '')}/licenca?${q}`, { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(t);
    const j = await r.json();
    const v = lerLicenca(j.licenca, codigo);
    if (v) {
      const antes = licencaOk();
      // O horário do servidor corrige o "último horário visto" (se o relógio do celular estiver adiantado, volta ao normal).
      ls.set(KEY_LIC, { codigo, token: j.licenca, bloqueado: !!j.bloqueado, visto: v.emitido, conferidoEm: Date.now() });
      if (antes !== licencaOk()) pintarTotais();
      if (avisar) toast(licencaOk() ? `Licença em dia ✓ Vale até ${new Date(v.ate).toLocaleDateString('pt-BR')}` : 'Licença ainda vencida.');
    } else if (avisar) toast('Resposta do servidor inválida.');
  } catch { if (avisar) toast('Sem internet: não deu para verificar agora.'); } finally {
    licBuscando = false;
    pintarLicenca();
  }
}
// Guarda o maior horário já visto (para perceber relógio voltado para trás).
function marcarHorario() {
  const l = ls.get(KEY_LIC, {});
  if (l.codigo && Date.now() > (l.visto || 0)) { l.visto = Date.now(); ls.set(KEY_LIC, l); }
}
function pintarLicenca() {
  const e = licencaEstado();
  const box = $('#licAviso');
  if (!box) return;
  const dias = e.ate ? Math.ceil((e.ate - Date.now()) / 86400000) : 0;
  const mostrar = e.ativa && (!e.ok || dias <= 3);
  box.hidden = !mostrar;
  if (mostrar) {
    box.className = 'lic-aviso ' + (e.ok ? 'lic-aviso--quase' : 'lic-aviso--travado');
    box.innerHTML = e.ok
      ? `⏳ A licença vence ${dias <= 0 ? 'hoje' : `em ${dias} dia(s)`}. Fale com o responsável para renovar.`
      : `🔒 <b>${e.motivo === 'relogio' ? 'A data do celular está errada' : e.motivo === 'bloqueado' ? 'Celular bloqueado'
        : e.motivo === 'verificando' || e.motivo === 'sem' ? 'Licença não ativada' : 'Licença vencida'}</b>: os cálculos estão travados. Toque aqui.`;
  }
  $('#licCodigo') && ($('#licCodigo').textContent = e.codigo || ls.get(KEY_LIC, {}).codigo || '…');
  $('#licStatus') && ($('#licStatus').textContent = !e.ativa ? 'Licença não exigida nesta versão.'
    : e.ok ? `Em dia ✓ Vale até ${new Date(e.ate).toLocaleDateString('pt-BR')}.`
      : e.motivo === 'relogio' ? 'A data/hora do celular está atrasada. Ajuste para a data certa (automática) e toque em "Verificar agora".'
        : e.motivo === 'bloqueado' ? 'Este celular foi bloqueado pelo responsável.'
          : e.motivo === 'vencida' ? `Venceu em ${new Date(e.ate).toLocaleDateString('pt-BR')}. Fale com o responsável; depois do pagamento, toque em "Verificar agora" com internet.`
            : 'Ainda não ativada. Mande o código acima para o responsável e, com internet, toque em "Verificar agora".');
}
function abrirLicenca() {
  pintarLicenca();
  $('#dlgLista').open && $('#dlgLista').close();
  $('#dlgLic').showModal();
}
if (licCfg()) {
  codigoDoAparelho().then(() => { marcarHorario(); pintarLicenca(); pintarTotais(); atualizarLicenca(); }).catch(() => {});
  addEventListener('online', () => atualizarLicenca());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { marcarHorario(); atualizarLicenca(); pintarTotais(); } });
  setInterval(() => { marcarHorario(); atualizarLicenca(); pintarTotais(); }, 30 * 60000);
}
$('#licAviso')?.addEventListener('click', abrirLicenca);
$('#btnLic')?.addEventListener('click', abrirLicenca);
$('#licVerificar')?.addEventListener('click', () => atualizarLicenca(true));
$('#licCopiar')?.addEventListener('click', async () => {
  const c = ls.get(KEY_LIC, {}).codigo;
  if (c) toast((await copiar(c)) ? `Código ${c} copiado ✓ Mande para o responsável.` : c);
});
pintarLicenca();

/* ---------- Atualização do app (aviso "Versão nova" ao abrir) ---------- */
// O APK publica na Release "caixa" um versao.json e o pacote das telas (caixa-web.zip). Ao abrir o app (e ao voltar
// para ele), se tiver versão nova pergunta "Atualizar" ou "Depois". Atualizar: se o APK instalado serve (apkMin), baixa
// só o pacote e reabre já atualizado (plugin Capgo Updater, sem instalar nada); senão, baixa o APK novo para instalar.
var URL_VERSAO = 'https://github.com/andersonrocharsrr-code/Clausclan/releases/download/caixa/versao.json'; // eslint-disable-line no-var
var KEY_ATU = 'caixa.atualizacao'; // eslint-disable-line no-var
var atuNova = null; // eslint-disable-line no-var
const versaoAtual = () => Number(window.CAIXA_VERSAO) || 0;
async function buscarVersao() {
  const http = plugin('CapacitorHttp');
  if (!http) return null;
  const r = await http.get({ url: `${URL_VERSAO}?t=${Date.now()}`, headers: { 'Cache-Control': 'no-cache' }, connectTimeout: 10000, readTimeout: 10000 });
  if (r.status !== 200) return null;
  return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
}
async function verificarAtualizacao() {
  if (!NATIVO || !versaoAtual() || $('#dlgAtualizar').open) return;
  // A mensagem aparece no máximo uma vez por dia.
  if (ls.get(KEY_ATU, {}).mostradoDia === hoje()) return;
  let v = null;
  try { v = await buscarVersao(); } catch { return; }
  if (!v || !(Number(v.versao) > versaoAtual())) return;
  let apk = 0;
  try { apk = Number((await plugin('App')?.getInfo())?.build) || 0; } catch { /* sem a informação */ }
  atuNova = { ...v, soTelas: apk >= Number(v.apkMin || Infinity) && !!plugin('CapacitorUpdater') };
  $('#atuTxt').innerHTML = `Tem uma versão nova do Caixa (<b>${esc(v.versao)}</b>). Você está na ${versaoAtual()}. Deseja atualizar?`;
  $('#atuObs').textContent = atuNova.soTelas ? 'Leva alguns segundos e o app abre de novo já atualizado. Seus lançamentos continuam.'
    : 'Esta versão precisa instalar o app de novo: toque em Atualizar, abra o arquivo baixado e toque em Instalar. Seus lançamentos continuam.';
  ls.set(KEY_ATU, { ...ls.get(KEY_ATU, {}), mostradoDia: hoje() });
  $('#dlgAtualizar').showModal();
}
$('#atuSim').addEventListener('click', async () => {
  const v = atuNova;
  if (!v) return;
  if (!v.soTelas) { // precisa do APK novo
    window.open(v.apk, '_system');
    $('#dlgAtualizar').close();
    return;
  }
  $('#dlgAtualizar').close();
  carregando(true);
  progressoSimulado('Baixando a versão nova…');
  try {
    const U = plugin('CapacitorUpdater');
    const pacote = await U.download({ url: v.zip, version: String(v.versao), checksum: v.checksum });
    ls.set(KEY_ATU, { ...ls.get(KEY_ATU, {}), atualizandoPara: v.versao });
    await U.set(pacote); // reabre o app já na versão nova
  } catch {
    carregando(false);
    toast('Não deu para baixar agora. Tente de novo com internet.');
  }
});
if (NATIVO) {
  // Confirma que esta versão abriu bem (se não confirmar, o plugin volta sozinho para a anterior).
  plugin('CapacitorUpdater')?.notifyAppReady?.().catch(() => {});
  const a = ls.get(KEY_ATU, {});
  if (a.atualizandoPara) {
    ls.set(KEY_ATU, { mostradoDia: a.mostradoDia });
    setTimeout(() => toast(versaoAtual() >= a.atualizandoPara ? `✅ App atualizado: versão ${versaoAtual()}` : 'A atualização não deu certo; continua na versão anterior.'), 800);
  }
  setTimeout(verificarAtualizacao, 1500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) verificarAtualizacao(); });
}

if (!NATIVO && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- microfone: falar a nota em vez de digitar ---------- */
// "Francisca de Oliveira pagou 350, devolveu 200 em mercadoria, nos 25%" → abre a linha da nota já preenchida
// (cliente, valor recebido, devolução) na faixa certa; falta só tocar em "✓ Lançar".
// "40", "50" ou "comissão" vai para Notas 40% e 50%; "25" (ou nada) vai para Notas 25%.
const NUM_PALAVRAS = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
  dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
  vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
  cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400,
  quinhentos: 500, quinhentas: 500, seiscentos: 600, seiscentas: 600, setecentos: 700, setecentas: 700,
  oitocentos: 800, oitocentas: 800, novecentos: 900, novecentas: 900 };
const semAcento = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
// Números por extenso viram dígitos: "trezentos e cinquenta" → 350, "mil e duzentos" → 1200.
function numerosPorExtenso(t) {
  t = t.replace(/\b(\d+)\s+mil(?:\s+e\s+(\d{1,3}))?\b/g, (_, a, b) => String(Number(a) * 1000 + Number(b || 0)));
  return t.replace(/\b(?:(?:zero|uma?|duas|dois|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzent[oa]s|trezent[oa]s|quatrocent[oa]s|quinhent[oa]s|seiscent[oa]s|setecent[oa]s|oitocent[oa]s|novecent[oa]s|mil)(?:[\s,]+e\s+|[\s,]+|(?=%)|$))+/g, (trecho) => {
    // Em português as partes de um número vêm ligadas por "e" ("quinhentos e vinte e cinco"); sem o "e"
    // ("quinhentos, vinte e cinco por cento") são dois números: 500 e 25.
    const saida = [];
    let total = 0, atual = 0, achou = false, ligado = true;
    const fechar = () => { if (achou) saida.push(String(total + atual)); total = 0; atual = 0; achou = false; };
    for (const w of trecho.replace(/,/g, ' ').trim().split(/\s+/)) {
      if (w === 'e') { ligado = true; continue; }
      if (w === 'mil') { total += (atual || 1) * 1000; atual = 0; achou = true; ligado = true; continue; }
      if (!(w in NUM_PALAVRAS)) continue;
      if (achou && !ligado) fechar();
      atual += NUM_PALAVRAS[w]; achou = true; ligado = false;
    }
    fechar();
    return saida.length ? `${saida.join(' ')} ` : trecho;
  });
}
// Valor depois de uma palavra-chave: "pagou R$ 350", "pagou 350,50", "devolveu 1.200 reais".
function valorDepois(t, chaves) {
  // Entre a palavra e o número não pode ter outra palavra-chave ("não devolveu, pagou 350" não é devolução de 350).
  const m = t.match(new RegExp(`\\b(?:${chaves})\\b(?:(?!pag|receb|devol|antecip|adiant|quit)[^0-9]){0,24}?(\\d[\\d.]*(?:,\\d{1,2})?)`));
  if (!m) return 0;
  let v = numero(m[1].replace(/\.(?=\d{3}\b)/g, ''));
  const cent = t.slice(m.index + m[0].length).match(/^\s*(?:reais)?\s*e\s+(\d{1,2})\s*centavos?/);
  if (cent) v += Number(cent[1]) / 100;
  return arred(v);
}
// Nome falado → com acentos do que foi dito e maiúscula nos nomes ("de", "da", "dos" ficam minúsculos).
// Palavras que não são nome de gente: verbos, "mercadoria", "reais", "nota"… nunca vão para o nome da cliente.
const NAO_NOME = new Set(('pegou pegar pega pego peguei levou levar leva levei ficou ficar fica com tirou tirar tira comprou comprar compra '
  + 'fez fazer faz deixou deixei deixar deixa recebeu recebi receber recebe pagou pago paguei pagar paga quitou devolveu devolvi devolucao '
  + 'devolvido quer queria vai foi tem teve mais menos outra outro nova novo mercadoria mercadorias produto produtos roupa roupas peca pecas '
  + 'reais real centavos valor total nota notas feita feitas reposicao abertura cliente clienta senhora senhor dona seu sua ela ele '
  + 'em no na nos nas um uma uns umas o a os as que pra para por ai entao agora hoje ontem amanha tambem so de novo mil '
  + 'antecipado antecipou adiantado comissao porcento por cento').split(' '));
const LIGA_NOME = /^(de|da|do|das|dos|e)$/;
function nomeFalado(trecho, falado) {
  const original = String(falado).split(/\s+/);
  let ws = trecho.replace(/[.,;:!?%]/g, ' ').replace(/\b\d+\b/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  // Palavras soltas antes do nome ("a cliente", "nota da") saem; depois, só nome e sobrenome: corta na primeira
  // palavra que não é nome ("Fernando pegou…" → "Fernando").
  while (ws.length && (NAO_NOME.has(ws[0]) || LIGA_NOME.test(ws[0]))) ws.shift();
  const corte = ws.findIndex((w) => NAO_NOME.has(w) && !LIGA_NOME.test(w));
  if (corte >= 0) ws = ws.slice(0, corte);
  while (ws.length && LIGA_NOME.test(ws[0])) ws.shift(); // "de", "da" sozinhos no começo ou no fim não são nome
  while (ws.length && LIGA_NOME.test(ws[ws.length - 1])) ws.pop();
  return ws.map((w) => {
    const o = original.find((x) => semAcento(x.toLowerCase()).replace(/[^a-z]/g, '') === w);
    const p = (o || w).replace(/[.,;:!?]/g, '').toLowerCase();
    return LIGA_NOME.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1);
  }).join(' ');
}
const mesmoNome = (a, b) => { const x = semAcento(String(a || '').toLowerCase()).trim(), y = semAcento(String(b || '').toLowerCase()).trim(); return !!x && !!y && (x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ')); };
// A cliente já pagou nota nesta semana? Então a nota feita para ela é reposição; se não, é abertura.
const clientePagou = (nome) => [...st.notas25, ...st.notas4050, ...micSessao.filter((x) => x.lista !== 'feitas')]
  .some((n) => mesmoNome(n.cliente, nome));

// Lê o que foi falado. Com "pagou"/"devolveu" é nota paga (25% ou 40/50%); só nome e valor é nota feita.
function lerFalaNota(falado) {
  // "por cento" vira % antes de ler os números (senão o "cento" virava 100).
  let t = numerosPorExtenso(semAcento(String(falado).toLowerCase()).replace(/r\$\s*/g, ' ').replace(/[“”"]/g, ' ').replace(/\s*por\s*cento\b/g, '%').replace(/\s+/g, ' '));
  t = t.replace(/(\d)\s*por\s*cento/g, '$1%');
  // "não devolveu (nada)", "sem devolução", "devolveu nada" = devolução zero.
  t = t.replace(/\b(?:nao|sem)\s+(?:devolveu|devolvi|devolucao|devolveram|teve devolucao)(?:\s+nada)?\b/g, ' devolucao 0 ')
    .replace(/\b(devolveu|devolvi|devolucao)\s+nada\b/g, '$1 0');
  // Nota paga: falou "pagou/recebido/devolveu" ou falou a faixa ("Raimunda, 500, 25%" = nota de 25% com 500 recebidos).
  const FALOU_FAIXA = /\b(?:25|40|50)\s*%|\bnos\s+(?:25|40|50)\b|\b40\s*(?:,|e|ou)?\s*50\b|comiss/;
  const paga = /\b(?:pagou|pago|paguei|recebi|recebido|recebeu|devolveu|devolvi|devolucao|devolvido|quitou)\b/.test(t) || FALOU_FAIXA.test(t);
  if (!paga) {
    // Nota feita: "Francisca de Oliveira, reposição de 1.385" ou só "Francisca de Oliveira, 1.385".
    let tipo = /\breposic|\brepos\b/.test(t) ? 'rp' : /\babertura\b/.test(t) ? 'ab' : '';
    const m = t.match(/(\d[\d.]*(?:,\d{1,2})?)/);
    const valor = m ? arred(numero(m[1].replace(/\.(?=\d{3}\b)/g, ''))) : 0;
    const nomeTxt = (m ? t.slice(0, m.index) : t)
      .replace(/\b(?:nota|notas|feita|feitas|fazer|fez|nova|de|em|no|na|valor|reais|uma|um)\b(?=\s*$)/g, ' ')
      .replace(/\b(?:reposicao|reposicoes|abertura|nota feita|fazer nota|fez nota|nova nota)\b/g, ' ')
      .replace(/^\s*(?:a|o)?\s*(?:cliente|clienta)\s*/, ' ').replace(/^\s*(?:a|o|de|da|do|das|dos)\s+/, ' ')
      .replace(/\s+(?:de|em|no|na|valor|com)\s*$/, ' ');
    const cliente = nomeFalado(nomeTxt.replace(/\s+(?:de|em|no|na|valor|com)\s*$/, ''), falado);
    const tipoFalado = !!tipo;
    if (!tipo) tipo = cliente && clientePagou(cliente) ? 'rp' : 'ab';
    return { lista: 'feitas', cliente, valor, tipo, tipoFalado };
  }
  // Faixa: "nos 40%", "40, 50%", "nota 25", "comissão em mercadoria".
  // A faixa só é "40/50" com % ou com "nos/nota" antes ("pagou 40" é valor, não faixa).
  const FAIXA_4050 = /(?:\b(?:nos|nas|na|no|nota|notas)\s+(?:40|50)\s*%?|\b(?:40|50)\s*%)(?:\s*(?:,|e|ou)?\s*(?:40|50)\s*%?)?(?=\s|,|\.|$)|\b40\s*(?:,|e|ou)?\s*50\b\s*%?/;
  const marca4050 = /\b(?:40|50)\s*%|\b(?:nos|nas|na|no|nota|notas)\s+(?:40|50)\b|\b40\s*(?:,|e|ou)?\s*50\b|comiss/;
  const lista = marca4050.test(t) ? 'notas4050' : 'notas25';
  if (lista === 'notas4050') t = t.replace(FAIXA_4050, ' ');
  t = t.replace(/\b(?:nos|nas|na|no|nota|notas)\s+25\s*%?(?=\s|,|\.|$)|\b25\s*%/, ' ').replace(/comiss[a-z]*\s*(?:em|de)?\s*mercadorias?/g, ' ');
  // Sem "pagou": o valor é o primeiro número que sobrou (a faixa já saiu do texto).
  const solto = t.replace(/\b(?:devolveu|devolvi|devolucao|devolvido|devolveram|devolve|antecipado|antecipou|adiantado)\b\D{0,24}\d[\d.]*(?:,\d{1,2})?/g, ' ')
    .match(/\d[\d.]*(?:,\d{1,2})?/);
  const valor = valorDepois(t, 'pagou|pago|paguei|recebi|recebido|recebeu|valor|quitou')
    || (solto ? arred(numero(solto[0].replace(/\.(?=\d{3}\b)/g, ''))) : 0);
  const devolucao = valorDepois(t, 'devolveu|devolvi|devolucao|devolvido|devolveram|devolve');
  const antecipado = valorDepois(t, 'antecipado|antecipou|adiantado');
  // Nome: o que vem antes de "pagou" (sem "nota", "cliente", "a/o" no começo).
  const corte = t.search(/\b(?:pagou|pago|paguei|recebi|recebido|recebeu|devolveu|devolvi|devolucao|devolvido|quitou)\b/);
  const corteNome = corte > 0 ? corte : t.search(/\d/); // sem "pagou": o nome vem antes do primeiro número
  const nomeTxt = (corteNome > 0 ? t.slice(0, corteNome) : '')
    .replace(/[.,;:!?%]/g, ' ').replace(/\b(?:nota|notas|nos|nas)\b/g, ' ')
    .replace(/^\s*(?:a|o)?\s*(?:cliente|clienta)\s*/, ' ').replace(/^\s*(?:a|o)\s+/, ' ');
  return { lista, cliente: nomeFalado(nomeTxt, falado), valor, devolucao, antecipado };
}

const dlgMic = $('#dlgMic');
// micSessao: as notas já conferidas ("✓ Correto") nesta fala; "Pronto" lança todas de uma vez.
let micTexto = '', micFim = null, micParar = null, micLido = null, micSessao = [];
function micMostrar(estado, texto) {
  if (estado != null) $('#micEstado').textContent = estado;
  if (texto != null) $('#micTexto').textContent = texto;
}
// Reconhecimento: no APK pelo plugin nativo (o WebView não tem); no navegador pelo do Chrome.
// Escuta até ficar MIC_SILENCIO ms sem falar nada (o reconhecimento do celular sozinho para com 1 ou 2 s de
// pausa: aqui ele recomeça na hora e junta o texto, e quem decide parar é o app). No começo espera um pouco mais.
const MIC_SILENCIO = 4000, MIC_INICIO = 6000;
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
let micSilencio = null, micVez = 0, micWeb = null;
function vigiarSilencio(parar) {
  let ultimo = Date.now(), falou = false;
  clearInterval(micSilencio);
  micSilencio = setInterval(() => {
    if (Date.now() - ultimo > (falou ? MIC_SILENCIO : MIC_INICIO)) { clearInterval(micSilencio); parar(); }
  }, 250);
  return () => { ultimo = Date.now(); falou = true; }; // chamar sempre que chegar texto novo
}
// Garante que nenhuma escuta anterior ficou ligada (senão o celular responde "já está escutando").
async function micDesligarNativo(SR) {
  await SR.setPTTState({ held: false }).catch(() => {});
  const ligado = async () => !!(await SR.isListening().catch(() => ({ listening: false })))?.listening;
  if (!(await ligado())) { await esperar(150); if (!(await ligado())) return; }
  await SR.stop().catch(() => {});
  for (let i = 0; i < 12 && (await ligado()); i++) await esperar(150);
  if (await ligado()) { await SR.forceStop({ timeout: 300 }).catch(() => {}); for (let i = 0; i < 10 && (await ligado()); i++) await esperar(150); }
  await esperar(250); // o celular precisa de um instante para liberar o microfone
}
// Mensagens do celular (em inglês) em português.
function erroMic(err) {
  const m = String(err?.message || err || '');
  if (/permission|denied|not.?allowed|insufficient/i.test(m)) return 'Libere o microfone para o Caixa nas configurações do celular.';
  if (/network|internet|server/i.test(m)) return 'Sem internet para entender a voz. Tente de novo com sinal.';
  if (/busy|already|running/i.test(m)) return 'O microfone ainda estava ocupado. Toque em Falar de novo.';
  return 'Não deu para usar o microfone. Toque em Falar de novo.';
}
async function micOuvir(vez) {
  micTexto = '';
  if (NATIVO) {
    const SR = plugin('SpeechRecognition');
    const perm = await SR.requestPermissions().catch(() => null);
    if (perm && perm.speechRecognition && perm.speechRecognition !== 'granted') throw new Error('permission denied');
    const { available } = await SR.available().catch(() => ({ available: false }));
    if (!available) throw new Error('Este celular não tem o reconhecimento de voz do Google.');
    await SR.removeAllListeners().catch(() => {});
    await micDesligarNativo(SR);
    if (vez !== micVez) return; // tocou de novo enquanto desligava a anterior
    let parando = false, juntado = '';
    const acabar = () => { clearInterval(micSilencio); if (vez === micVez) micFim?.(); };
    const parar = async () => {
      if (parando) return;
      parando = true;
      clearInterval(micSilencio);
      await SR.setPTTState({ held: false }).catch(() => {});
      await SR.stop().catch(() => {});
      setTimeout(acabar, 2000); // se o "parou" não chegar, termina assim mesmo
    };
    const ouviu = vigiarSilencio(parar);
    await SR.addListener('partialResults', (e) => {
      if (vez !== micVez) return;
      // Entre uma pausa e outra o plugin junta o que já foi dito em "accumulated"; o trecho atual vem em "matches".
      if (e.accumulated != null) juntado = e.accumulated;
      const atual = e.isRestarting ? '' : (e.matches?.[0] || '');
      const x = (e.accumulatedText || [juntado, atual].filter(Boolean).join(' ')).trim();
      if (x && x !== micTexto) { micTexto = x; micMostrar(null, x); ouviu(); }
    });
    // "Parou" também acontece a cada pausa (ele recomeça sozinho): só termina quando o app mandou parar.
    await SR.addListener('listeningState', (e) => { if ((e.state || e.status) === 'stopped' && parando) acabar(); });
    await SR.addListener('error', (e) => { if (!/NO_MATCH|SPEECH_TIMEOUT|no.?match|timeout/i.test(`${e.code} ${e.message}`)) parar(); });
    micParar = parar;
    await SR.setPTTState({ held: true }).catch(() => {});
    // Sem mexer no volume do celular (o "silenciar bipe" do plugin abaixava o volume das notificações).
    const opcoes = { language: 'pt-BR', maxResults: 3, partialResults: true, popup: false, continuousPTT: true, muteRecognizerBeep: false };
    // Se ainda tinha uma escuta terminando, desliga à força e tenta de novo (até 3 vezes) antes de dar erro.
    for (let tentativa = 1; ; tentativa++) {
      try { await SR.start(opcoes); break; } catch (err) {
        if (tentativa >= 3 || !/already|running|busy/i.test(String(err?.message || err))) { clearInterval(micSilencio); throw err; }
        await SR.setPTTState({ held: false }).catch(() => {});
        await SR.stop().catch(() => {});
        await SR.forceStop({ timeout: 300 }).catch(() => {});
        await esperar(700 * tentativa);
        if (vez !== micVez) return;
        await SR.setPTTState({ held: true }).catch(() => {});
      }
    }
    return;
  }
  const W = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!W) throw new Error('Este navegador não tem reconhecimento de voz. Use o Chrome ou o app.');
  try { micWeb?.abort(); } catch {}
  const r = new W();
  micWeb = r;
  r.lang = 'pt-BR'; r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;
  const parar = () => { clearInterval(micSilencio); try { r.stop(); } catch {} };
  const ouviu = vigiarSilencio(parar);
  r.onresult = (e) => { const x = [...e.results].map((y) => y[0].transcript).join(' ').trim(); if (x && x !== micTexto) { micTexto = x; micMostrar(null, x); ouviu(); } };
  r.onerror = (e) => { if (e.error === 'not-allowed') micMostrar('Libere o microfone para usar.', ''); };
  r.onend = () => { clearInterval(micSilencio); if (vez === micVez) micFim?.(); };
  micParar = parar;
  r.start();
}
const NOME_DESTINO = { notas25: 'Nota 25%', notas4050: 'Nota 40% e 50%', feitas: 'Nota feita' };
const resumoMic = (x) => (x.lista === 'feitas'
  ? `${NOME_DESTINO.feitas} ${x.tipo === 'rp' ? 'Rp' : 'Ab'} · ${x.cliente || 'sem nome'} · ${R$(x.valor)}`
  : `${NOME_DESTINO[x.lista]} · ${x.cliente || 'sem nome'} · recebeu ${R$(x.valor)}${x.devolucao ? ` · devolveu ${R$(x.devolucao)}` : ''}`);
// Conferência: o que vai em cada campo, antes de lançar; em cima, as notas já marcadas como corretas.
function micConferencia(x) {
  const lin = (r, v) => `<div><span>${r}</span><b>${v}</b></div>`;
  const campos = x.lista === 'feitas'
    ? [lin('Cliente', esc(x.cliente) || '<i>sem nome</i>'), lin('Nota', x.tipo === 'rp' ? 'Rp (reposição)' : 'Ab (abertura)'), lin('Valor', R$(x.valor))]
    : [lin('Cliente', esc(x.cliente) || '<i>sem nome</i>'), lin('Valor recebido', R$(x.valor)), lin('Devolução', R$(x.devolucao || 0)),
      ...(x.antecipado ? [lin('Antecipado', R$(x.antecipado))] : [])];
  $('#micConf').innerHTML = `<p class="mic-conf__tit">${NOME_DESTINO[x.lista]}</p>${campos.join('')}`;
  $('#micConf').hidden = false;
}
function pintarSessao() {
  const box = $('#micSessao');
  box.hidden = !micSessao.length;
  box.innerHTML = micSessao.map((x) => `<p>✓ ${esc(resumoMic(x))}</p>`).join('');
}
function micModo(modo) { // 'ouvindo' | 'conferir' | 'erro'
  dlgMic.classList.toggle('ouvindo', modo === 'ouvindo');
  $('#micDica').hidden = modo === 'conferir' || micSessao.length > 0;
  if (modo !== 'conferir') $('#micConf').hidden = true;
  $('#micCorreto').hidden = modo !== 'conferir';
  $('#micDeNovo').hidden = modo === 'ouvindo';
  // "Pronto" lança: aparece na conferência ou quando já tem nota marcada como correta.
  $('#micPronto').hidden = !(modo === 'conferir' || (micSessao.length && modo !== 'ouvindo'));
  $('#micParar').hidden = modo !== 'ouvindo';
  const n = micSessao.length + (modo === 'conferir' ? 1 : 0);
  $('#micPronto').textContent = n > 1 ? `✓ Pronto, lançar as ${n}` : '✓ Pronto, lançar';
  pintarSessao();
}
async function micAbrir() {
  const vez = ++micVez; // cada toque é uma escuta nova; o que sobrar da anterior é ignorado
  micLido = null;
  micMostrar(micSessao.length ? 'Pode falar a próxima…' : 'Pode falar…', '');
  micModo('ouvindo');
  if (!dlgMic.open) dlgMic.showModal();
  let terminou = false;
  const acabou = new Promise((ok) => { micFim = () => { if (!terminou) { terminou = true; ok(); } }; });
  try { await micOuvir(vez); } catch (err) {
    if (vez !== micVez) return;
    micModo('erro'); micMostrar(/navegador|não tem o reconhecimento/.test(err?.message || '') ? err.message : erroMic(err), ''); return;
  }
  if (vez !== micVez) return;
  const limite = setTimeout(() => { if (vez === micVez) micParar?.(); }, 60000);
  await acabou;
  clearTimeout(limite);
  if (vez !== micVez || !dlgMic.open) return; // cancelou ou já começou outra escuta
  const falado = micTexto.trim();
  const x = falado ? lerFalaNota(falado) : null;
  if (!x || !x.valor) {
    micModo('erro');
    micMostrar(falado ? 'Não entendi o valor. Fale de novo.' : 'Não ouvi nada. Fale de novo.', falado);
    return;
  }
  // Nota feita logo depois de uma nota paga, sem falar o nome: é da mesma cliente, e é reposição.
  const ultima = micSessao[micSessao.length - 1];
  if (x.lista === 'feitas' && !x.cliente && ultima) {
    x.cliente = ultima.cliente;
    if (!x.tipoFalado && ultima.lista !== 'feitas') x.tipo = 'rp';
  }
  micLido = x;
  micModo('conferir');
  micMostrar('Confira:', `“${falado}”`);
  micConferencia(x);
}
// Lança tudo o que foi conferido, cada nota na sua lista; dá para desfazer por 3 segundos.
function micLancar() {
  const itens = [...micSessao, ...(micLido ? [micLido] : [])];
  micSessao = []; micLido = null;
  dlgMic.close();
  document.activeElement?.blur(); // o diálogo devolve o foco ao 🎤 e isso atrapalharia a rolagem
  if (!itens.length) return;
  if (abaAtual !== 'receb') abrirAba('receb');
  const lancados = itens.map((x) => {
    const nota = x.lista === 'feitas'
      ? { id: uid(), cliente: x.cliente, data: diaLanc(), tipo: x.tipo, ab: x.tipo === 'ab' ? 1 : 0, rp: x.tipo === 'rp' ? 1 : 0, valor: x.valor }
      : { id: uid(), dia: diaLanc(), cidade: st.cidade, cliente: x.cliente, valor: x.valor, devolucao: x.devolucao || 0,
        ...(x.antecipado ? { antecipado: x.antecipado } : {}) };
    st[x.lista].push(nota);
    abrirLista(x.lista);
    return [x.lista, nota];
  });
  const listas = [...new Set(lancados.map(([l]) => l))];
  salvarAtual(); listas.forEach(pintarLista); pintarTotais();
  setTimeout(() => {
    const [l, nota] = lancados[lancados.length - 1];
    const el = [...$$(`[data-lista="${l}"] .item`)][st[l].indexOf(nota)];
    if (el) mostrarNoMeio(el);
  }, 60);
  oferecerDesfazer(lancados.length > 1 ? `${lancados.length} lançamentos ✓` : 'Lançado ✓', () => {
    lancados.forEach(([l, nota]) => { const i = st[l].indexOf(nota); if (i >= 0) st[l].splice(i, 1); });
    salvarAtual(); listas.forEach(pintarLista); pintarTotais();
  });
  // Só nota paga, sem nota feita depois: pergunta se já lança a nota nova, como no "✓ Lançar".
  const ult = itens[itens.length - 1];
  if (ult.lista !== 'feitas') setTimeout(() => perguntarNovaNota(ult.cliente), 3200);
}
$('#btnMic').addEventListener('click', (e) => { e.stopPropagation(); e.currentTarget.blur(); micSessao = []; micAbrir(); });
$('#micParar').addEventListener('click', () => micParar?.());
// "✓ Correto": guarda esta nota e já escuta a próxima (ex.: a reposição que ela pegou).
$('#micCorreto').addEventListener('click', () => { if (micLido) micSessao.push(micLido); micLido = null; micAbrir(); });
$('#micPronto').addEventListener('click', () => micLancar());
$('#micDeNovo').addEventListener('click', () => micAbrir());
$('#micCancelar').addEventListener('click', () => { micSessao = []; micLido = null; micParar?.(); micVez++; clearInterval(micSilencio); dlgMic.close(); });
// Fechou a janela (botão voltar do celular) com o microfone ligado: desliga.
dlgMic.addEventListener('close', () => {
  setTimeout(() => $('#btnMic').blur(), 0); // o diálogo devolve o foco ao 🎤: tira para não ficar marcado
  if (dlgMic.classList.contains('ouvindo')) { micParar?.(); micVez++; clearInterval(micSilencio); dlgMic.classList.remove('ouvindo'); } });
window.lerFalaNota = lerFalaNota; // para teste

/* ---------- treinamento: como fechar o caixa (o ⚙ abre o guia) ---------- */
// Folha de caixa do exemplo do treinamento: desenhada com o mesmo código do "Gerar caixa".
const FOLHA_EXEMPLO = {
  nome: '', cidade: 'Rio Branco', data: '26/10/2026', semana: '4', foiCobrar: '23.500,00', qtNotas: '25', vPep5: '1.175,00',
  antecipados: '335,50', qtNotasDeixadas: '25', pinos: '3', valorPepinos: '687,00', pepinoParcial: '200,00',
  notas25: '9.000,00', notas4050: '2.500,00', pepinoExtra: '900,00', recebimento: '12.935,50',
  depEspecie: '', depPix: '', depBanco: '11.395,50', // semana 4 (não é a de pagamento): depósito no banco/TED vale: '360,00', ajuda: '280,00', mecanica: '', despSupervisor: '',
  excedido: '', valorDeixado: '23.690,00', assinatura: '',
  outros: ['400,00 (Salário seu nome)', '350,00 (Semanal nome do pila)', '150,00 (Despesa pila)'], obs: [],
  extras: [
    { numero: '117926', cidade: 'Rio Branco', valor: '226,50', vendedora: 'Antonia Conceição' },
    { numero: '117641', cidade: 'Rio Branco', valor: '306,00', vendedora: 'Joana Lima' },
    { numero: '118210', cidade: 'Rio Branco', valor: '367,50', vendedora: 'Rita Alves' },
  ],
};
let folhaGuiaUrl = null;
async function folhaDoGuia() {
  if (!folhaGuiaUrl) folhaGuiaUrl = URL.createObjectURL(await desenharCaixa(FOLHA_EXEMPLO));
  return folhaGuiaUrl;
}
$('#guiaFolhaAbrir').addEventListener('click', async () => {
  const img = $('#guiaFolhaGrande');
  img.src = await folhaDoGuia();
  img.classList.remove('zoom');
  $('#dlgFolhaGuia').showModal();
  $('#dlgFolhaGuia .tela-rolar').scrollTo(0, 0);
});
$('#guiaFolhaGrande').addEventListener('click', (e) => e.currentTarget.classList.toggle('zoom'));
$('#guiaFolhaFechar').addEventListener('click', () => $('#dlgFolhaGuia').close());
// O guia em telas: um passo por vez, com Voltar/Próximo, barra de progresso e arrastar para o lado.
const guiaPassos = [...$$('#dlgGuia .guia > li')];
let guiaAtual = 0;
// Índice na capa: o título de cada passo; tocar leva direto até ele.
$('#guiaIndice').innerHTML = guiaPassos.slice(1).map((li, i) =>
  `<li><button type="button" data-ir="${i + 1}"><span>${i + 1}</span>${esc(li.querySelector('h3')?.textContent || '')}</button></li>`).join('');
$('#guiaIndice').addEventListener('click', (e) => { const b = e.target.closest('[data-ir]'); if (b) guiaIr(Number(b.dataset.ir)); });
function guiaIr(n, dir = n > guiaAtual ? 1 : -1) {
  guiaAtual = Math.max(0, Math.min(guiaPassos.length - 1, n));
  guiaPassos.forEach((li, i) => {
    li.hidden = i !== guiaAtual;
    li.classList.remove('entra-dir', 'entra-esq');
  });
  const li = guiaPassos[guiaAtual];
  void li.offsetWidth; // reinicia a animação
  li.classList.add(dir > 0 ? 'entra-dir' : 'entra-esq');
  const total = guiaPassos.length - 1;
  $('#guiaEtapa').textContent = guiaAtual === 0 ? `${total} passos` : `Passo ${guiaAtual} de ${total}`;
  $('#guiaBarra').style.width = `${(guiaAtual / total) * 100}%`;
  $('#guiaVoltar').hidden = guiaAtual === 0;
  $('#guiaProximo').textContent = guiaAtual === 0 ? 'Começar ›' : guiaAtual === total ? 'Concluir ✓' : 'Próximo ›';
  $('#guiaCorpo').scrollTop = 0;
}
$('#guiaProximo').addEventListener('click', () => {
  if (guiaAtual === guiaPassos.length - 1) { $('#dlgGuia').close(); toast('Guia concluído ✓'); return; }
  guiaIr(guiaAtual + 1, 1);
});
$('#guiaVoltar').addEventListener('click', () => guiaIr(guiaAtual - 1, -1));
$('#guiaFechar').addEventListener('click', () => $('#dlgGuia').close());
// Arrastar para o lado passa o passo (só se o gesto for mais de lado do que para cima/baixo).
let guiaToque = null;
$('#guiaCorpo').addEventListener('touchstart', (e) => { const t = e.touches[0]; guiaToque = { x: t.clientX, y: t.clientY }; }, { passive: true });
$('#guiaCorpo').addEventListener('touchend', (e) => {
  if (!guiaToque) return;
  const t = e.changedTouches[0], dx = t.clientX - guiaToque.x, dy = t.clientY - guiaToque.y;
  guiaToque = null;
  if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  if (dx < 0 && guiaAtual < guiaPassos.length - 1) guiaIr(guiaAtual + 1, 1);
  if (dx > 0 && guiaAtual > 0) guiaIr(guiaAtual - 1, -1);
}, { passive: true });
function abrirGuia() {
  folhaDoGuia().then((u) => { $('#guiaFolhaMini').src = u; }).catch(() => {});
  guiaIr(0, 1);
  $('#dlgGuia').showModal();
}
// ⚙ abre o menu; o guia só abre quando toca em "Guia para fechamento de caixa".
$('#btnConfig').addEventListener('click', () => $('#dlgMenuConfig').showModal());
$('#btnAbrirGuia').addEventListener('click', () => { $('#dlgMenuConfig').close(); abrirGuia(); });
// Vídeo explicativo: só carrega quando abre (vem da internet) e para quando fecha.
const videoGuia = $('#videoGuia');
$('#btnAbrirVideo').addEventListener('click', () => {
  $('#dlgMenuConfig').close();
  $('#videoErro').hidden = true;
  if (!videoGuia.src) videoGuia.src = videoGuia.dataset.src;
  $('#dlgVideo').showModal();
  videoGuia.play().catch(() => {});
});
videoGuia.addEventListener('error', () => { $('#videoErro').hidden = false; });
$('#videoFechar').addEventListener('click', () => $('#dlgVideo').close());
$('#dlgVideo').addEventListener('close', () => videoGuia.pause());
