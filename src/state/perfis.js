// Who sees what. Each role reaches only its own pages and actions.

export const PERFIS = {
  gerente: {
    cargo: 'Gerente',
    resumo: 'Vê tudo',
    inicio: 'painel',
    paginas: ['painel', 'estoquegeral', 'pcp', 'mapa', 'mapamistura', 'lotes', 'relatorios', 'historicomaquinas', 'historicobags', 'recebimento', 'producao', 'apontar', 'andamento', 'misturas', 'estoque', 'maquinas', 'cadastros', 'usuarios', 'crm', 'crmempresas', 'crmatividades', 'crmhistorico', 'crmindicadores'],
    acoes: ['editarRota', 'apontar', 'enviar', 'excluirLote', 'devolver', 'verMapa', 'verFicha', 'ensacar', 'moverBag']
  },
  pcp: {
    cargo: 'Planejamento e controle',
    resumo: 'Central do PCP, mapa, estoque, rotas e máquinas',
    inicio: 'pcp',
    paginas: ['pcp', 'estoquegeral', 'mapa', 'mapamistura', 'lotes', 'relatorios', 'historicomaquinas', 'historicobags', 'producao', 'misturas', 'estoque', 'rotas', 'rotasmistura', 'materiais', 'maquinas'],
    acoes: ['editarRota', 'enviar', 'excluirLote', 'devolver', 'verMapa', 'verFicha', 'moverBag']
  },
  logistica: {
    cargo: 'Operador logístico',
    resumo: 'Só recebimento',
    inicio: 'recebimento',
    chao: true,
    paginas: ['recebimento'],
    acoes: ['devolver', 'ensacar', 'moverBag']
  },
  producao: {
    cargo: 'Operador de produção',
    resumo: 'Só lançamento de produção',
    inicio: 'andamento',
    chao: true,
    paginas: ['apontar', 'andamento', 'lancamentos'],
    acoes: ['apontar', 'ensacar', 'moverBag']
  }
};

export const dadosDoPerfil = perfil => PERFIS[perfil.tipo] ?? PERFIS.gerente;
export const pode = (perfil, acao) => dadosDoPerfil(perfil).acoes.includes(acao);
// The admin area belongs to the admin alone, whatever their role.
export const veAPagina = (perfil, pagina) => (pagina === 'admin' ? Boolean(perfil.admin) : dadosDoPerfil(perfil).paginas.includes(pagina));
// Shop-floor roles work on a tablet: same layout as everyone, with larger controls.
export const noChaoDeFabrica = perfil => Boolean(dadosDoPerfil(perfil).chao);
