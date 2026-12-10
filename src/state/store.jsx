import {createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState} from 'react';
import {computeBalances, filaDe, statusFrom} from './balance.js';
import {aoMudar, carregarTudo, diferencas, gravar, mensagemDeErro, supabase} from './banco.js';
import {semLote} from './excluir.js';
import {concluirPasso} from './crm.js';
import {areaDoLote, areaDoProcesso} from './mistura.js';
import {lotesEfetivos} from './movimentos.js';

const MAQUINA_KEY = 'fluxo:maquina';
// The shop floor works either production or mixing; each tablet remembers which.
const AREA_KEY = 'fluxo:area';

function lerMaquina() {
  try {
    return localStorage.getItem(MAQUINA_KEY) ?? '';
  } catch {
    return '';
  }
}
function lerArea() {
  try {
    return localStorage.getItem(AREA_KEY) === 'mistura' ? 'mistura' : 'producao';
  } catch {
    return 'producao';
  }
}

const addMissing = (list, names) => {
  const known = new Set(list.map(i => i.nome));
  return [...list, ...names.filter(n => n && !known.has(n)).map(nome => ({nome, ativo: true}))];
};

function remember(cadastros, {clientes = [], materiais = [], processos = [], cores = []}) {
  return {
    ...cadastros,
    clientes: addMissing(cadastros.clientes, clientes),
    materiais: addMissing(cadastros.materiais, materiais),
    processos: addMissing(cadastros.processos, processos),
    cores: addMissing(cadastros.cores, cores)
  };
}

const now = () => new Date().toISOString();

const mapAberto = (state, id, fn) => ({...state, abertos: state.abertos.map(p => (p.id === id ? fn(p) : p))});

function reducer(state, action) {
  switch (action.type) {
    case 'receive':
      return {
        ...state,
        lotes: [...state.lotes, action.lote],
        cadastros: remember(state.cadastros, {
          clientes: [action.lote.cliente],
          materiais: action.lote.materiais,
          cores: [action.lote.cor],
          processos: action.lote.rota
        })
      };
    case 'iniciar':
      return {
        ...state,
        abertos: [...state.abertos, {...action.processo, inicio: now(), pausas: []}]
      };
    case 'pausar':
      return mapAberto(state, action.id, p => ({...p, pausas: [...p.pausas, {inicio: now(), fim: null, motivo: action.motivo, obs: action.obs}]}));
    case 'retomar':
      return mapAberto(state, action.id, p => ({...p, pausas: p.pausas.map(x => (x.fim ? x : {...x, fim: now()}))}));
    case 'adicionarBags':
      // A bag put in while the machine runs: the process keeps who added it and when.
      return mapAberto(state, action.id, p => {
        const bags = [...(p.bags ?? []), ...action.bags];
        return {...p, bags, usado: bags.reduce((s, e) => s + e.peso, 0)};
      });
    case 'sairBag': {
      // One bag finished while the machine keeps running with the others.
      const st = mapAberto(state, action.id, p => {
        const bags = (p.bags ?? []).filter(e => e.bag !== action.bag);
        const lote = bags.some(e => e.lote === p.lote) ? p.lote : bags[0]?.lote ?? p.lote;
        return {...p, bags, lote, usado: bags.reduce((s, e) => s + e.peso, 0)};
      });
      const filhos = action.filhos ?? [];
      return {
        ...st,
        apontamentos: [...st.apontamentos, action.ap],
        lotes: filhos.length ? [...st.lotes, ...filhos] : st.lotes,
        cadastros: filhos.length ? remember(st.cadastros, {materiais: filhos.flatMap(f => f.materiais)}) : st.cadastros
      };
    }
    case 'sairBags': {
      // Some bags finished together; the ones not posted keep running in the machine.
      const saem = new Set(action.bags);
      const ajustes = action.ajustes ?? {};
      const st = mapAberto(state, action.id, p => {
        // The bags that stay may have received (or given) material from the ones that left.
        const bags = (p.bags ?? []).filter(e => !saem.has(e.bag)).map(e => (ajustes[e.bag] != null ? {...e, peso: ajustes[e.bag]} : e));
        const lote = bags.some(e => e.lote === p.lote) ? p.lote : bags[0]?.lote ?? p.lote;
        return {...p, bags, lote, usado: bags.reduce((s, e) => s + e.peso, 0)};
      });
      const filhos = action.filhos ?? [];
      return {
        ...st,
        apontamentos: [...st.apontamentos, ...action.aps],
        lotes: filhos.length ? [...st.lotes, ...filhos] : st.lotes,
        cadastros: filhos.length ? remember(st.cadastros, {materiais: filhos.flatMap(f => f.materiais)}) : st.cadastros
      };
    }
    case 'retirarBag':
      return mapAberto(state, action.id, p => {
        const bags = (p.bags ?? []).filter(e => e.bag !== action.bag);
        const lote = bags.some(e => e.lote === p.lote) ? p.lote : bags[0]?.lote ?? p.lote;
        return {...p, bags, lote, usado: bags.reduce((s, e) => s + e.peso, 0)};
      });
    case 'cancelar':
      return {...state, abertos: state.abertos.filter(p => p.id !== action.id)};
    case 'finalizar':
      return {
        ...state,
        abertos: state.abertos.filter(p => p.id !== action.id),
        apontamentos: [...state.apontamentos, ...(action.aps ?? [action.ap])],
        lotes: [...state.lotes, ...action.filhos],
        cadastros: remember(state.cadastros, {materiais: action.filhos.flatMap(f => f.materiais)})
      };
    case 'rota':
      return {
        ...state,
        lotes: state.lotes.map(l =>
          l.lote === action.lote
            ? {...l, rota: action.rota, rotaLog: [...(l.rotaLog ?? []), {quando: now(), por: action.por, antes: l.rota ?? [], depois: action.rota}]}
            : l
        )
      };
    case 'misturar':
      return {
        ...state,
        misturas: [...state.misturas, action.mistura],
        lotes: [...state.lotes, action.lote],
        cadastros: remember(state.cadastros, {materiais: action.lote.materiais})
      };
    case 'enviar':
      return {
        ...state,
        envios: [...state.envios, action.envio],
        ordens: action.fechar ? state.ordens.filter(o => o.lote !== action.envio.lote) : state.ordens,
        cadastros: remember(state.cadastros, {clientes: [action.envio.cliente]})
      };
    case 'cadastro': {
      const list = state.cadastros[action.lista];
      const next =
        action.op === 'add'
          ? addMissing(list, [action.nome])
          : action.op === 'remover'
            ? list.filter(i => i.nome !== action.nome)
            : list.map(i => (i.nome === action.nome ? {...i, ativo: !i.ativo} : i));
      return {...state, cadastros: {...state.cadastros, [action.lista]: next}};
    }
    case 'salvarRota': {
      if (action.rota.tipo === 'mistura') {
        const lista = state.cadastros.rotasMistura;
        const existe = lista.some(r => r.id === action.rota.id);
        return {...state, cadastros: {...state.cadastros, rotasMistura: existe ? lista.map(r => (r.id === action.rota.id ? action.rota : r)) : [...lista, action.rota]}};
      }
      // A material belongs to one route: linking it here takes it off any other.
      const ligados = new Set(action.rota.materiais);
      const rotas = state.cadastros.rotas.map(r => ({...r, materiais: r.materiais.filter(m => !ligados.has(m))}));
      const exists = rotas.some(r => r.id === action.rota.id);
      return {
        ...state,
        cadastros: {
          ...state.cadastros,
          rotas: exists ? rotas.map(r => (r.id === action.rota.id ? action.rota : r)) : [...rotas, action.rota]
        }
      };
    }
    case 'salvarMaquina': {
      const lista = state.cadastros.processos;
      const existe = lista.some(m => m.nome === action.maquina.nome);
      return {
        ...state,
        cadastros: {
          ...state.cadastros,
          processos: existe ? lista.map(m => (m.nome === action.maquina.nome ? {...m, ...action.maquina} : m)) : [...lista, action.maquina]
        }
      };
    }
    case 'devolver':
      return {...state, devolucoes: [...state.devolucoes, ...action.devolucoes]};
    case 'desfazerDevolucao':
      return {...state, devolucoes: state.devolucoes.filter(d => d.id !== action.id)};
    case 'ensacar':
      // The caçamba becomes bags; the lot keeps its number and now follows the bags' routes.
      return {
        ...state,
        ensaques: [...state.ensaques, action.ensaque],
        cadastros: remember(state.cadastros, {materiais: action.ensaque.materiais})
      };
    case 'transferir': {
      // Bags that change lot; with a running machine they go straight into its process.
      const st = {...state, transferencias: [...state.transferencias, ...action.transferencias]};
      if (!action.processo) return st;
      return mapAberto(st, action.processo, p => {
        const bags = [...(p.bags ?? []), ...action.entradas];
        return {...p, bags, usado: bags.reduce((s, e) => s + e.peso, 0)};
      });
    }
    case 'excluirLote':
      return semLote(state, action.lote);
    case 'removerRota':
      return {
        ...state,
        cadastros: {...state.cadastros, rotas: state.cadastros.rotas.filter(r => r.id !== action.id), rotasMistura: state.cadastros.rotasMistura.filter(r => r.id !== action.id)}
      };
    case 'maquina':
      return {...state, maquina: action.maquina};
    case 'area':
      return {...state, area: action.area, maquina: ''};
    case 'crmSalvar': {
      const lista = state.crm[action.colecao];
      const antes = lista.find(i => i.id === action.item.id);
      // Kept in memory only (the database stamps its own): lets "days without activity" count new items.
      const item = antes ? action.item : {criadoEm: new Date().toISOString(), ...action.item};
      const crm = {...state.crm, [action.colecao]: antes ? lista.map(i => (i.id === item.id ? {...i, ...item} : i)) : [...lista, item]};
      return {...state, crm};
    }
    case 'crmPasso':
      return {...state, crm: concluirPasso(state.crm, action.negocioId, action.extra)};
    case 'crmRemover': {
      const {crm} = state;
      const fora = i => i.id !== action.id;
      if (action.colecao === 'empresas') {
        const negocios = new Set(crm.negocios.filter(n => n.empresaId === action.id).map(n => n.id));
        return {
          ...state,
          crm: {
            ...crm,
            empresas: crm.empresas.filter(fora),
            contatos: crm.contatos.filter(c => c.empresaId !== action.id),
            negocios: crm.negocios.filter(n => n.empresaId !== action.id),
            atividades: crm.atividades.filter(a => a.empresaId !== action.id && !negocios.has(a.negocioId))
          }
        };
      }
      if (action.colecao === 'negocios')
        return {...state, crm: {...crm, negocios: crm.negocios.filter(fora), atividades: crm.atividades.filter(a => a.negocioId !== action.id)}};
      return {...state, crm: {...crm, [action.colecao]: crm[action.colecao].filter(fora)}};
    }
    case 'carregar':
      return {...state, ...action.dados};
    default:
      return state;
  }
}

const Store = createContext(null);

export function StoreProvider({children, perfil, inicial}) {
  const [state, dispatch] = useReducer(reducer, undefined, () => ({...inicial, perfil, maquina: lerMaquina(), area: lerArea()}));
  const [toast, setToast] = useState(null);
  const [dialog, setDialog] = useState(null);
  const navigator = useRef(null);
  // What the database is known to hold; every state change is compared against it.
  const salvo = useRef(state);
  const gravacoes = useRef(Promise.resolve());
  const pendentes = useRef(0);

  const recarregar = useCallback(async () => {
    const dados = await carregarTudo(perfil.tipo);
    salvo.current = {...salvo.current, ...dados};
    dispatch({type: 'carregar', dados});
  }, [perfil.tipo]);

  useEffect(() => {
    const mudancas = diferencas(salvo.current, state);
    salvo.current = state;
    if (!mudancas.length) return;
    pendentes.current += 1;
    gravacoes.current = gravacoes.current
      .then(() => gravar(mudancas))
      .catch(erro => {
        // The screen already moved on: show what happened and go back to what really got saved.
        setToast({status: 'Não foi salvo', title: 'A alteração foi desfeita', detail: mensagemDeErro(erro), icon: 'alert', key: Date.now()});
        // The admin sees every failed save; recording it must never get in the way of the screen.
        supabase
          .from('erros_app')
          .insert({nome: perfil.nome, mensagem: mensagemDeErro(erro), detalhe: [erro?.code, erro?.message, erro?.details].filter(Boolean).join(' · ').slice(0, 1000), tela: location.hash.replace('#/', '') || null})
          .then(() => {}, () => {});
        return recarregar();
      })
      .catch(() => {})
      .finally(() => {
        pendentes.current -= 1;
      });
  }, [state]);

  // Other tablets and offices: refresh shortly after anyone changes something.
  useEffect(() => {
    let espera;
    const parar = aoMudar(() => {
      clearTimeout(espera);
      espera = setTimeout(function tentar() {
        if (pendentes.current) espera = setTimeout(tentar, 500);
        else recarregar().catch(() => {});
      }, 500);
    });
    return () => {
      clearTimeout(espera);
      parar();
    };
  }, [recarregar]);

  const notify = useCallback(next => setToast({...next, key: Date.now()}), []);
  // The lots as the plant works them: caçambas bagged or still locked, bags moved between lots.
  const efetivos = useMemo(
    () => lotesEfetivos(state.lotes, {ensaques: state.ensaques, transferencias: state.transferencias, apontamentos: state.apontamentos, abertos: state.abertos}),
    [state.lotes, state.ensaques, state.transferencias, state.apontamentos, state.abertos]
  );
  const balances = useMemo(() => computeBalances({...state, lotes: efetivos}), [state, efetivos]);
  const fila = useMemo(() => filaDe({...state, lotes: efetivos}, balances), [state, efetivos, balances]);

  const value = useMemo(() => {
    const ordemDe = lote => state.ordens.find(o => o.lote === lote);
    const loteDe = id => efetivos.find(l => l.lote === id);
    const balancoDe = id => balances.get(id);
    const statusDe = lote => statusFrom(lote, balances.get(lote.lote), ordemDe(lote.lote));
    const ativos = lista => state.cadastros[lista].filter(i => i.ativo).map(i => i.nome);
    // What the shop floor sees in the area it is working: production or mixing.
    const naArea = lote => areaDoLote(typeof lote === 'string' ? loteDe(lote) : lote) === state.area;
    const abertosArea = state.abertos.filter(p => areaDoProcesso(p, loteDe) === state.area);
    return {
      ...state,
      lotes: efetivos,
      naArea,
      abertosArea,
      balances,
      fila,
      ordemDe,
      loteDe,
      balancoDe,
      statusDe,
      ativos,
      toast,
      notify,
      dismissToast: () => setToast(null),
      abrirLote: lote => navigator.current?.(areaDoLote(loteDe(lote)) === 'mistura' ? 'mapamistura' : 'mapa', {lote}),
      dialog,
      openDialog: setDialog,
      closeDialog: () => setDialog(null),
      go: (...args) => navigator.current?.(...args),
      setNavigator: fn => {
        navigator.current = fn;
      },
      receive: lote => dispatch({type: 'receive', lote}),
      iniciar: processo => dispatch({type: 'iniciar', processo}),
      pausar: (id, motivo, obs) => dispatch({type: 'pausar', id, motivo, obs}),
      retomar: id => dispatch({type: 'retomar', id}),
      cancelar: id => dispatch({type: 'cancelar', id}),
      adicionarBags: (id, bags) => dispatch({type: 'adicionarBags', id, bags}),
      retirarBag: (id, bag) => dispatch({type: 'retirarBag', id, bag}),
      sairBag: (id, bag, ap, filhos = []) => dispatch({type: 'sairBag', id, bag, ap, filhos}),
      sairBags: (id, bags, aps, filhos, ajustes) => dispatch({type: 'sairBags', id, bags, aps, filhos, ajustes}),
      finalizar: payload => dispatch({type: 'finalizar', ...payload}),
      mudarRota: (lote, rota) => dispatch({type: 'rota', lote, rota, por: state.perfil.nome}),
      misturar: payload => dispatch({type: 'misturar', ...payload}),
      enviar: payload => dispatch({type: 'enviar', ...payload}),
      cadastro: (lista, op, nome) => dispatch({type: 'cadastro', lista, op, nome}),
      salvarRota: rota => dispatch({type: 'salvarRota', rota}),
      salvarMaquina: maquina => dispatch({type: 'salvarMaquina', maquina}),
      removerRota: id => dispatch({type: 'removerRota', id}),
      excluirLote: lote => dispatch({type: 'excluirLote', lote}),
      devolver: devolucoes => dispatch({type: 'devolver', devolucoes}),
      desfazerDevolucao: id => dispatch({type: 'desfazerDevolucao', id}),
      setMaquina: maquina => {
        try {
          localStorage.setItem(MAQUINA_KEY, maquina);
        } catch {
          // Without storage the choice lasts for this visit.
        }
        dispatch({type: 'maquina', maquina});
      },
      setArea: area => {
        try {
          localStorage.setItem(AREA_KEY, area);
          localStorage.setItem(MAQUINA_KEY, '');
        } catch {
          // Without storage the choice lasts for this visit.
        }
        dispatch({type: 'area', area});
      },
      ensacar: ensaque => dispatch({type: 'ensacar', ensaque}),
      transferir: (transferencias, processo = null, entradas = []) => dispatch({type: 'transferir', transferencias, processo, entradas}),
      crmSalvar: (colecao, item) => dispatch({type: 'crmSalvar', colecao, item}),
      crmPasso: (negocioId, extra) => dispatch({type: 'crmPasso', negocioId, extra}),
      crmRemover: (colecao, id) => dispatch({type: 'crmRemover', colecao, id}),
      recarregarDados: recarregar,
      sair: () => supabase.auth.signOut(),
    };
  }, [state, efetivos, balances, fila, toast, dialog, notify]);

  return <Store.Provider value={value}>{children}</Store.Provider>;
}

export const useStore = () => useContext(Store);
