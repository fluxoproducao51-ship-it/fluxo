// Mixing: finished bags of several production lots go into a new lot, which runs through a mixing
// route like any lot runs through its production route. The bags taken leave the production stock
// the moment the mix is created.

export const ehMistura = lote => lote?.origem?.tipo === 'mistura';

// A process belongs to mixing when the bags in it belong to a mixing lot.
export const loteDoProcesso = proc => proc.bags?.[0]?.lote ?? proc.lote;
export const areaDoProcesso = (proc, loteDe) => (ehMistura(loteDe(loteDoProcesso(proc))) ? 'mistura' : 'producao');
export const areaDoLote = lote => (ehMistura(lote) ? 'mistura' : 'producao');

// Bags can only be picked by name while nothing left this lot's stock by weight alone (older
// shipments or mixes that did not say which bags): otherwise the bags no longer match the balance.
export const saidasPorBag = (b, lote) =>
  b.envios.every(e => e.bags?.length) && b.misturas.every(m => m.itens.filter(i => i.lote === lote).every(i => i.bag));

// Finished production bags that can go into a mix, lot by lot.
export function bagsParaMistura({lotes, balances}) {
  const lista = [];
  for (const l of lotes) {
    if (ehMistura(l)) continue;
    const b = balances.get(l.lote);
    if (!b?.porBag) continue;
    const bags = b.bags.filter(x => x.status === 'estoque');
    if (!bags.length) continue;
    // When older exits took weight without naming bags, this lot goes into a mix by weight, up to its balance.
    lista.push({lote: l, bags, saldo: b.est, porPeso: !saidasPorBag(b, l.lote)});
  }
  return lista.sort((a, b) => a.lote.data.localeCompare(b.lote.data) || a.lote.lote.localeCompare(b.lote.lote));
}

export function proximaMistura(lotes) {
  const numeros = lotes.map(l => /^MIX-(\d+)$/.exec(l.lote)?.[1]).filter(Boolean).map(Number);
  return `MIX-${String((numeros.length ? Math.max(...numeros) : 0) + 1).padStart(3, '0')}`;
}
