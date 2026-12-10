import {useEffect, useMemo, useState} from 'react';
import {useStore} from '../state/store.jsx';
import {kg, title, today} from '../state/data.js';
import {rotaDoBag} from '../state/bags.js';
import {bagsMovimentaveis, podeReceberBags} from '../state/movimentos.js';
import {Button} from './Button.jsx';
import {Icon} from './Icon.jsx';

// A bag that hasn't been through any machine moves to another lot. The lot that receives it keeps its
// number and shows where the bag came from; the lot it left shows where it went, and its weight
// no longer counts there. With a running process (`proc`), the bags go straight into the machine.
export function MoverBags({destino: destinoFixo = null, proc = null, onClose}) {
  const {lotes, balances, loteDe, transferir, notify, perfil} = useStore();
  const [destino, setDestino] = useState(proc?.lote ?? destinoFixo ?? '');
  const [marcados, setMarcados] = useState(() => new Set());
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState(null);
  useEffect(() => {
    const key = e => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  const destinos = useMemo(
    () => lotes.filter(l => podeReceberBags(l, balances.get(l.lote))).sort((a, b) => b.data.localeCompare(a.data) || b.lote.localeCompare(a.lote)),
    [lotes, balances]
  );
  const fontes = useMemo(() => bagsMovimentaveis({lotes, balances}, {area: 'producao', exceto: destino}), [lotes, balances, destino]);
  const q = busca.trim().toUpperCase();
  const visiveis = fontes.filter(f => !q || f.lote.lote.toUpperCase().includes(q) || (f.lote.cliente ?? '').includes(q) || f.bags.some(x => (x.material ?? '').includes(q)));
  const escolhidos = fontes.flatMap(f => f.bags.filter(x => marcados.has(x.id)));
  const total = escolhidos.reduce((s, x) => s + x.peso, 0);
  const loteDestino = loteDe(destino);
  const materialMaquina = proc?.bags?.[0]?.material ?? null;

  const alterna = lista =>
    setMarcados(m => {
      const n = new Set(m);
      const todos = lista.every(x => n.has(x.id));
      for (const x of lista) {
        if (todos) n.delete(x.id);
        else n.add(x.id);
      }
      return n;
    });

  const confirmar = () => {
    if (!loteDestino) return setErro('Escolha o lote que vai receber os bags.');
    if (!escolhidos.length) return setErro('Marque os bags que vão para o lote ' + destino + '.');
    const base = Date.now();
    const quem = perfil.nome.toUpperCase();
    // Inside a running machine the bag follows the route of the bags already there, from this machine on.
    const vizinho = proc?.bags?.find(e => e.lote === destino) ?? null;
    const rotaProc = proc ? (vizinho ? rotaDoBag(loteDestino, vizinho.i) : balances.get(destino)?.rota ?? []) : null;
    const etapa = proc ? Math.max(0, rotaProc.indexOf(proc.setor) >= 0 ? rotaProc.indexOf(proc.setor) : vizinho?.etapa ?? 0) : 0;
    const n0 = loteDestino.bags.length;
    const transferencias = escolhidos.map((x, k) => ({
      id: `tr-${base}-${String(k).padStart(3, '0')}`,
      deLote: x.lote,
      deBag: x.i,
      paraLote: destino,
      peso: x.peso,
      material: x.material,
      rota: proc && rotaProc.length ? rotaProc : null,
      processo: proc?.id ?? null,
      data: today(),
      responsavel: quem
    }));
    const entradas = proc
      ? escolhidos.map((x, k) => ({
          bag: `${destino}#${n0 + k + 1}`,
          lote: destino,
          n: n0 + k + 1,
          i: n0 + k,
          material: x.material,
          etapa,
          peso: x.peso,
          entrada: new Date().toISOString(),
          operador: perfil.tipo === 'producao' ? quem : proc.operador
        }))
      : [];
    transferir(transferencias, proc?.id ?? null, entradas);
    const deOnde = [...new Set(escolhidos.map(x => x.lote))];
    notify({
      status: proc ? `${escolhidos.length === 1 ? 'Bag entrou' : 'Bags entraram'} em ${title(proc.setor)}` : `${escolhidos.length === 1 ? 'Bag movido' : 'Bags movidos'} para o lote ${destino}`,
      title: `${escolhidos.length} ${escolhidos.length === 1 ? 'bag' : 'bags'} · ${kg(total)}`,
      detail: `Vieram ${deOnde.length === 1 ? `do lote ${deOnde[0]}` : `dos lotes ${deOnde.join(', ')}`} · agora fazem parte do lote ${destino}`,
      icon: proc ? 'plus' : 'refresh'
    });
    onClose();
  };

  return (
    <>
      <div className="sheet-veil" style={{zIndex: 70}} onClick={onClose} />
      <div className="dialog dialog-largo" role="dialog" aria-modal="true" aria-label="Trazer bag de outro lote">
        <h2 className="wiz-q" style={{margin: 0}}>{proc ? `Trazer bag de outro lote para a ${title(proc.setor)}` : 'Mover bags entre lotes'}</h2>
        <p className="page-sub">
          {proc
            ? `A máquina continua rodando. O bag passa a fazer parte do lote ${destino}, que mostra de onde ele veio.`
            : 'Só bags que ainda não passaram por nenhuma máquina. O lote que recebe mantém o número e mostra de onde cada bag veio.'}
        </p>

        {!proc && (
          <label className="field" style={{marginTop: 12, maxWidth: 460}}>
            <span>Lote que vai receber os bags</span>
            <select
              className="input"
              value={destino}
              disabled={Boolean(destinoFixo)}
              onChange={e => {
                setDestino(e.target.value);
                setMarcados(new Set());
              }}
            >
              <option value="">Selecione o lote</option>
              {destinos.map(l => (
                <option key={l.lote} value={l.lote}>
                  {l.lote} · {title(l.cliente)} · {(l.materiais ?? []).map(title).join(', ') || '—'}
                </option>
              ))}
            </select>
          </label>
        )}

        {destino && (
          <>
            <div className="mover-busca">
              <label className="search" style={{maxWidth: 360}}>
                <Icon name="search" size={16} />
                <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Procurar lote, cliente ou material" aria-label="Procurar bag" />
              </label>
              <small>Bags que ainda não passaram por máquina, de outros lotes.</small>
            </div>
            <div className="mix-fontes mover-fontes">
              {visiveis.map(f => {
                const meus = f.bags.filter(x => marcados.has(x.id));
                const todos = meus.length === f.bags.length;
                return (
                  <div key={f.lote.lote} className={`mix-fonte ${meus.length ? 'on' : ''}`}>
                    <div className="mix-fonte-topo">
                      <div>
                        <b className="mono">Lote {f.lote.lote}</b>
                        <span>
                          {title(f.lote.cliente)} · {f.bags.length} {f.bags.length === 1 ? 'bag disponível' : 'bags disponíveis'}
                        </span>
                      </div>
                      <Button size="sm" variant={todos ? 'secondary' : 'ghost'} label={todos ? 'Desmarcar todos' : 'Marcar todos'} onClick={() => alterna(f.bags)} />
                    </div>
                    <div className="envio-bags-lista">
                      {f.bags.map(x => (
                        <label key={x.id} className={`envio-bag ${marcados.has(x.id) ? 'on' : ''}`}>
                          <input type="checkbox" checked={marcados.has(x.id)} onChange={() => alterna([x])} />
                          <b>Bag {x.n}</b>
                          <span>
                            {title(x.material)}
                            {materialMaquina && x.material !== materialMaquina ? ' · outro material' : ''}
                          </span>
                          <span className="mono">{kg(x.peso)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
              {!fontes.length && <div className="empty">Nenhum bag de outro lote disponível: todos já passaram por máquina ou estão em caçamba.</div>}
              {fontes.length > 0 && !visiveis.length && <div className="empty">Nada com "{busca.trim()}".</div>}
            </div>
          </>
        )}

        {escolhidos.length > 0 && (
          <p className="envio-bags-total" style={{marginTop: 12}}>
            Vão <b>{escolhidos.length}</b> {escolhidos.length === 1 ? 'bag' : 'bags'} · <b>{kg(total)}</b> para o lote <b>{destino}</b>
            {materialMaquina && escolhidos.some(x => x.material !== materialMaquina) ? ` · atenção: a máquina está rodando ${title(materialMaquina)}` : ''}
          </p>
        )}

        <div className="wiz-foot" style={{marginTop: 16}}>
          <Button variant="secondary" size="lg" label="Voltar" onClick={onClose} />
          <div style={{display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'flex-end'}}>
            {erro && <span className="wiz-err">{erro}</span>}
            <Button variant="primary" size="lg" icon={proc ? 'plus' : 'refresh'} label={proc ? `Colocar na máquina ${escolhidos.length || ''}`.trim() : `Mover ${escolhidos.length || ''}`.trim()} onClick={confirmar} />
          </div>
        </div>
      </div>
    </>
  );
}
