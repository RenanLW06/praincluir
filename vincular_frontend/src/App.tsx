import { useAuth } from "./AuthContext.tsx";
import Dashboard from "./Dashboard.tsx";
import Layout from "./Layout.tsx";
import Login from "./Login.tsx";
import TelaCriancas from "./TelaCriancas.tsx";
import TelaHistorico from "./TelaHistorico.tsx";
import TelaImportacao from "./TelaImportacao.tsx";
import TelaDiario from "./TelaDiario.tsx";
import TelaMonitores from "./TelaMonitores.tsx";
import TelaPresenca from "./TelaPresenca.tsx";
import TelaRelatorios from "./TelaRelatorios.tsx";
import TelaSalas from "./TelaSalas.tsx";
import { usePagina } from "./usePagina.ts";
import type { Usuario } from "./tipos.ts";

function Conteudo({ usuario, sair }: { usuario: Usuario; sair: () => Promise<void> }) {
  const [pagina, ir] = usePagina(usuario.perfil);

  return (
    <Layout usuario={usuario} pagina={pagina} aoNavegar={ir} aoSair={() => void sair()}>
      {pagina === "visao" && <Dashboard aoNavegar={ir} />}
      {pagina === "presenca" && <TelaPresenca />}
      {pagina === "criancas" && <TelaCriancas perfil={usuario.perfil} />}
      {pagina === "importacao" && <TelaImportacao />}
      {pagina === "salas" && <TelaSalas />}
      {pagina === "relatorios" && <TelaRelatorios />}
      {pagina === "diario" && <TelaDiario />}
      {pagina === "monitores" && <TelaMonitores euId={usuario.id} />}
      {pagina === "historico" && <TelaHistorico />}
    </Layout>
  );
}

export default function App() {
  const { sessao, sair } = useAuth();
  if (!sessao) return <Login />;
  return <Conteudo usuario={sessao.usuario} sair={sair} />;
}
