import { Cabecalho } from "./Layout.tsx";
import PresencaPorCrianca from "./PresencaPorCrianca.tsx";

/** Presença: feita pelo administrador, criança por criança, na entrada. */
export default function TelaPresenca() {
  return (
    <div className="space-y-4">
      <Cabecalho
        eyebrow="Frequência"
        titulo="Presença"
        subtitulo="Na entrada, procure a criança pelo nome e marque a presença nas aulas do dia."
      />
      <PresencaPorCrianca />
    </div>
  );
}
