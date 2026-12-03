import { lazy, Suspense } from "react";

import { useAuth } from "./AuthContext.tsx";
import Layout from "./Layout.tsx";
import Login from "./Login.tsx";

// Cada tela é baixada só quando é aberta: o primeiro carregamento fica bem menor
// (ajuda no celular com internet fraca).
const Dashboard = lazy(() => import("./Dashboard.tsx"));
const TelaCriancas = lazy(() => import("./TelaCriancas.tsx"));
const TelaDiario = lazy(() => import("./TelaDiario.tsx"));
const TelaHistorico = lazy(() => import("./TelaHistorico.tsx"));
const TelaImportacao = lazy(() => import("./TelaImportacao.tsx"));
const TelaMonitores = lazy(() => import("./TelaMonitores.tsx"));
const TelaPresenca = lazy(() => import("./TelaPresenca.tsx"));
const TelaRelatorios = lazy(() => import("./TelaRelatorios.tsx"));
const TelaSalas = lazy(() => import("./TelaSalas.tsx"));
import { usePagina } from "./usePagina.ts";
import type { Usuario } from "./tipos.ts";

function Conteudo({ usuario, sair }: { usuario: Usuario; sair: () => Promise<void> }) {
  const [pagina, ir] = usePagina(usuario.perfil);

  return (
    <Layout usuario={usuario} pagina={pagina} aoNavegar={ir} aoSair={() => void sair()}>
      <Suspense fallback={<p className="py-16 text-center text-stone-500">Carregando...</p>}>
        {pagina === "visao" && <Dashboard aoNavegar={ir} />}
        {pagina === "presenca" && <TelaPresenca />}
        {pagina === "criancas" && <TelaCriancas perfil={usuario.perfil} />}
        {pagina === "importacao" && <TelaImportacao />}
        {pagina === "salas" && <TelaSalas />}
        {pagina === "relatorios" && <TelaRelatorios />}
        {pagina === "diario" && <TelaDiario />}
        {pagina === "monitores" && <TelaMonitores euId={usuario.id} />}
        {pagina === "historico" && <TelaHistorico />}
      </Suspense>
    </Layout>
  );
}

export default function App() {
  const { sessao, sair } = useAuth();
  if (!sessao) return <Login />;
  return <Conteudo usuario={sessao.usuario} sair={sair} />;
}
