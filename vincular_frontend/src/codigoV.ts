// Código V lido de um crachá (leitor de código de barras/QR ou câmera). Sem React, para poder testar.
import qrcode from "qrcode-generator";

/** "v 0736", " V0736\n" ou "VINCULAR:V0736" -> "V0736"; null se não parece um Código V. */
export function codigoVLido(texto: string): string | null {
  const achado = /\bv\s*-?\s*(\d{1,8})\s*$/i.exec(texto.trim());
  return achado ? `V${achado[1]}` : null;
}

/** Desenho do QR como um único caminho SVG (um quadradinho por módulo escuro), sem HTML injetado. */
export function caminhoQr(conteudo: string): { lado: number; d: string } {
  const qr = qrcode(0, "M");
  qr.addData(conteudo);
  qr.make();
  const lado = qr.getModuleCount();
  const partes: string[] = [];
  for (let y = 0; y < lado; y++) {
    for (let x = 0; x < lado; x++) if (qr.isDark(y, x)) partes.push(`M${x} ${y}h1v1h-1z`);
  }
  return { lado, d: partes.join("") };
}
