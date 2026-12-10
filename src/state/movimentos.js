// Bags that change shape or owner before any machine touches them. A lot as received is never
// rewritten: a caçamba bagged afterwards (ensaques) and a bag moved to another lot (transferencias)
// are records of their own, and every screen sees the lot as those records leave it.

export const CACAMBA = 'CAÇAMBA';

// Lots that already went through a machine keep their volumes as they are, caçamba or not.
function lotesComHistorico(apontamentos, abertos) {
  const com = new Set(apontamentos.map(a => a.lote));
  for (const p of abertos) {
    com.add(p.lote);
    for (const e of p.bags ?? []) com.add(e.lote);
  }
  return com;
}

const preenche = (lista, n, valor = null) => Array.from({length: n}, (_, i) => lista?.[i] ?? valor);

// The lots as the plant works them now.
// - A caçamba lot not bagged yet stays locked (`aguardandoEnsaque`): no machine sees it.
// - A bagged caçamba lot has the bags weighed when it was bagged, each with its material and route.
// - A moved bag leaves its lot (`bagsTransferidos`) and is added at the end of the other one
//   (`bagsOrigem` says where it came from). Moves apply in the order they were made.
export function lotesEfetivos(lotes, {ensaques = [], transferencias = [], apontamentos = [], abertos = []} = {}) {
  if (!ensaques.length && !transferencias.length && !lotes.some(l => l.embalagem === CACAMBA)) return lotes;
  const historico = lotesComHistorico(apontamentos, abertos);
  const porLote = new Map(ensaques.map(e => [e.lote, e]));
  const mapa = new Map();
  for (const l of lotes) {
    const recebido = l.pesoEntrada ?? (l.bags ?? []).reduce((s, b) => s + b, 0);
    const ensaque = porLote.get(l.lote);
    let lote = l;
    if (ensaque) {
      const rota = l.rota?.length ? l.rota : ensaque.rota ?? [];
      lote = {
        ...l,
        pesoEntrada: recebido,
        // Received as a caçamba, worked from now on as big bags.
        embalagem: 'BIG BAG',
        embalagemRecebida: l.embalagem,
        bags: ensaque.bags,
        bagsMateriais: ensaque.materiais,
        bagsRotas: (ensaque.rotas ?? []).some(Boolean) ? preenche(ensaque.rotas, ensaque.bags.length) : null,
        materiais: [...new Set(ensaque.materiais.filter(Boolean))],
        rota,
        ensaque
      };
    } else if (l.embalagem === CACAMBA && !historico.has(l.lote)) lote = {...l, aguardandoEnsaque: true};
    mapa.set(l.lote, lote);
  }
  for (const t of [...transferencias].sort((a, b) => a.id.localeCompare(b.id))) {
    const de = mapa.get(t.deLote);
    const para = mapa.get(t.paraLote);
    if (!para) continue;
    // The lot a bag came from may have been deleted since: the bag stays where it went.
    if (de) mapa.set(t.deLote, {...de, bagsTransferidos: {...de.bagsTransferidos, [t.deBag]: t}});
    const n = para.bags.length;
    const recebido = para.pesoEntrada ?? para.bags.reduce((s, b) => s + b, 0);
    mapa.set(t.paraLote, {
      ...para,
      pesoEntrada: recebido,
      bags: [...para.bags, t.peso],
      bagsMateriais: [...preenche(para.bagsMateriais, n, para.materiais?.[0] ?? null), t.material],
      bagsRotas: t.rota?.length || para.bagsRotas ? [...preenche(para.bagsRotas, n), t.rota?.length ? t.rota : null] : null,
      materiais: para.materiais?.includes(t.material) || !t.material ? para.materiais : [...(para.materiais ?? []), t.material],
      bagsOrigem: {...para.bagsOrigem, [n]: t}
    });
  }
  return lotes.map(l => mapa.get(l.lote));
}

// Bags that can still change lot: waiting for their first machine, never processed, not sent back.
export function bagsMovimentaveis({lotes, balances}, {area, exceto} = {}) {
  const lista = [];
  for (const l of lotes) {
    if (l.lote === exceto || l.aguardandoEnsaque) continue;
    if (area && (l.origem?.tipo === 'mistura' ? 'mistura' : 'producao') !== area) continue;
    const b = balances.get(l.lote);
    if (!b?.porBag) continue;
    const bags = b.bags.filter(x => x.status === 'fila' && !x.hist.length && x.etapa === 0);
    if (bags.length) lista.push({lote: l, bags});
  }
  return lista.sort((a, b) => a.lote.data.localeCompare(b.lote.data) || a.lote.lote.localeCompare(b.lote.lote));
}

// A lot can receive bags while it is not a locked caçamba, has a route and is still open.
export const podeReceberBags = (lote, b) => Boolean(lote && b && !lote.aguardandoEnsaque && b.aberto && lote.origem?.tipo !== 'mistura');
