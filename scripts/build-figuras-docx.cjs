// Genera el .docx de figuras a partir de docs/FIGURAS-DOCUMENTO-TESIS.md
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, ImageRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell,
  WidthType, ShadingType, LevelFormat, PageBreak, BorderStyle, Footer, PageNumber,
} = require("docx");

const ROOT = process.argv[2];
const OUT = process.argv[3];
const CAP = process.argv[4] || path.join(ROOT, "docs", "capturas");
const md = fs.readFileSync(path.join(ROOT, "docs", "FIGURAS-DOCUMENTO-TESIS.md"), "utf8").split(/\r?\n/);

const FONT = "Times New Roman";
const PAGE_W = 11906, PAGE_H = 16838, MARGIN = 1440; // A4, 1"
const CONTENT_W = PAGE_W - 2 * MARGIN; // 9026 DXA
const MAX_W_PX = Math.round((CONTENT_W / 1440) * 96); // ~602 px
const MAX_H_PX = Math.round(8.3 * 96);

const clean = (s) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*/g, "").replace(/`/g, "").replace(/(^|[^\\])\*/g, "$1").trim();

// Texto con **negrita** y *cursiva* → runs
function runs(s, base = {}) {
  s = s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/`/g, "");
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(new TextRun({ text: s.slice(last, m.index), ...base }));
    const t = m[0];
    out.push(t.startsWith("**") ? new TextRun({ text: t.slice(2, -2), bold: true, ...base }) : new TextRun({ text: t.slice(1, -1), italics: true, ...base }));
    last = m.index + t.length;
  }
  if (last < s.length) out.push(new TextRun({ text: s.slice(last), ...base }));
  return out;
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), data: b };
}
function image(file) {
  const jpg = path.join(CAP, file.replace(/\.png$/, ".jpg"));
  const sizes = fs.existsSync(path.join(CAP, "sizes.json")) ? JSON.parse(fs.readFileSync(path.join(CAP, "sizes.json"), "utf8")) : {};
  let w, h, data, kind = "png";
  if (fs.existsSync(jpg) && sizes[file]) { [w, h] = sizes[file]; data = fs.readFileSync(jpg); kind = "jpg"; }
  else {
    const p = path.join(CAP, file);
    if (!fs.existsSync(p)) throw new Error("Falta imagen " + file);
    ({ w, h, data } = pngSize(p));
  }
  let W = MAX_W_PX, H = Math.round((h / w) * W);
  if (H > MAX_H_PX) { H = MAX_H_PX; W = Math.round((w / h) * H); }
  return new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 60 }, keepNext: true, keepLines: true,
    children: [new ImageRun({ type: kind, data, transformation: { width: W, height: H }, altText: { title: file, description: file, name: file } })] });
}

const P = (children, opts = {}) => new Paragraph({ spacing: { after: 120, line: 276 }, ...opts, children });
const border = { style: BorderStyle.SINGLE, size: 4, color: "A6A6A6" };
const borders = { top: border, bottom: border, left: border, right: border };
function table(rows, widths) {
  return new Table({
    width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: widths,
    rows: rows.map((r, i) => new TableRow({ tableHeader: i === 0, children: r.map((c, j) => new TableCell({
      borders, width: { size: widths[j], type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 100, right: 100 },
      shading: i === 0 ? { fill: "D9E2F3", type: ShadingType.CLEAR, color: "auto" } : undefined,
      children: [new Paragraph({ children: runs(c, { size: 19, bold: i === 0 ? true : undefined }) })],
    })) })),
  });
}

const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split(" | ").map((c) => c.trim());
const isSep = (l) => /^\|[-| ]+\|$/.test(l.trim());

const body = [];
let section = "";
let annexN = 0;

// Portada / instrucciones
body.push(new Paragraph({ heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, children: [new TextRun("Figuras para el documento de tesis")] }));
body.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: "Huequitas Trust · capturas con título y nota (APA 7) · 07/12/2026", italics: true })] }));
body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun("Instrucciones para insertar las figuras")] }));
const instr = [
  "Repositorio del código fuente (para el anexo): https://github.com/0xJ3an/huequitas-trust",
  "Este archivo acompaña a «Documento_Capstone_Sexto_Avance_Desarrollo_Del_Proyecto.docx». Cada figura indica en qué apartado va y, cuando corresponde, qué figura actual reemplaza.",
  "Formato APA 7: «Figura N» en negrita; en la línea siguiente, el título en cursiva; después, la imagen; debajo, «Nota.» en cursiva seguida del texto.",
  "La numeración es la propuesta para el cuerpo del documento. Las figuras actuales de los anexos (14, 15 y 16) se renumeran después de las del cuerpo.",
  "Las figuras que dicen «Mantener la figura actual» no cambian. Los fragmentos de código van en un anexo propio (figuras A1 en adelante).",
  "Fuente al final de cada nota: «Captura del prototipo en entorno controlado (elaboración propia, 2026)» o, en las de código y terminal, «Fragmento del código fuente del prototipo (elaboración propia, 2026)».",
];
for (const t of instr) body.push(new Paragraph({ numbering: { reference: "bullets", level: 0 }, spacing: { after: 80 }, children: runs(t) }));

let i = 0;
let inSection = 0; // 1..5 según "## N."
let pendingTable = null;

function flushTable() {
  if (!pendingTable) return;
  const { header, rows } = pendingTable;
  pendingTable = null;
  if (inSection === 1) {
    body.push(table([header, ...rows], [3100, 1500, 4426]));
    return;
  }
  for (const r of rows) {
    if (inSection === 4) { // anexo: Archivo | Título | Explicación
      const files = [...r[0].matchAll(/`([^`]+\.png)`/g)].map((m) => m[1]);
      annexN++;
      figure(`A${annexN}`, r[1], r[2], files, "Anexo: fragmentos de código del prototipo", "Fragmento del código fuente del prototipo (elaboración propia, 2026).");
      continue;
    }
    const [num, archivo, titulo, nota] = r;
    const files = [...archivo.replace(/\(completa:[^)]*\)/, "").matchAll(/`([^`]+\.png)`/g)].map((m) => m[1]);
    const keepNote = /se mantiene/i.test(archivo) || /sin cambios/i.test(archivo);
    const m = num.match(/^(\d+)(?: \((\d+)\))?/);
    const n = m ? m[1] : num;
    const replaces = m && m[2] ? (m[2] === n && keepNote ? `Figura ${m[2]} actual (se mantiene)` : `Reemplaza la Figura ${m[2]} actual`) : "Figura nueva";
    if (/sin cambios/i.test(archivo)) {
      body.push(new Paragraph({ spacing: { before: 200, after: 60 }, children: [new TextRun({ text: `Figura ${n}`, bold: true })] }));
      body.push(P(runs(titulo)));
      body.push(P([new TextRun({ text: "Mantener la figura actual del documento (diagrama propio). Sin cambios.", color: "595959" })]));
      continue;
    }
    // Primer archivo citado (a veces la tabla dice «se mantiene la actual»)
    figure(n, titulo, keepNote ? (nota === "Se mantiene la nota actual." ? "Mantener la nota actual del documento." : nota) : nota, files, section, null, replaces, archivo);
  }
}

function figure(n, titulo, nota, files, where, fuente, replaces, archivoRaw) {
  body.push(new Paragraph({ spacing: { before: 280, after: 40 }, keepNext: true, children: [
    new TextRun({ text: `Ubicación: ${where}${replaces ? " · " + replaces : ""}`, size: 18, color: "1F4E79" }),
  ] }));
  body.push(new Paragraph({ spacing: { after: 40 }, keepNext: true, children: [
    new TextRun({ text: `Archivo: ${files.join(" · ")}${archivoRaw && /se mantiene/i.test(archivoRaw) ? " (es la captura ya usada en el documento)" : ""}`, size: 18, color: "7F7F7F" }),
  ] }));
  body.push(new Paragraph({ spacing: { after: 0 }, keepNext: true, children: [new TextRun({ text: `Figura ${n}`, bold: true })] }));
  body.push(new Paragraph({ spacing: { after: 60 }, keepNext: true, children: runs(titulo.replace(/^\*|\*$/g, ""), { italics: true }) }));
  files.forEach((f, k) => {
    if (files.length > 1) body.push(new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 60, after: 0 }, children: [new TextRun({ text: `(${String.fromCharCode(97 + k)})`, size: 18 })] }));
    body.push(image(f));
  });
  const fuenteTxt = fuente ?? (/codigo|terminal|produccion/.test(files.join(" ")) ? "Fragmento del código fuente y salida real del prototipo (elaboración propia, 2026)." : "Captura del prototipo en entorno controlado (elaboración propia, 2026).");
  body.push(new Paragraph({ spacing: { before: 60, after: 200, line: 276 }, alignment: AlignmentType.JUSTIFIED, children: [
    new TextRun({ text: "Nota.", italics: true }), new TextRun(" "), ...runs(nota), new TextRun(" " + fuenteTxt),
  ] }));
}

for (; i < md.length; i++) {
  const l = md[i];
  if (l.startsWith("|")) {
    if (isSep(l)) continue;
    const c = cells(l);
    if (!pendingTable) pendingTable = { header: c, rows: [] };
    else pendingTable.rows.push(c);
    continue;
  }
  flushTable();
  if (l.startsWith("# ")) continue;
  const h2 = l.match(/^## (\d)\. (.*)/);
  if (h2) {
    inSection = Number(h2[1]); section = inSection === 4 ? "Anexo: fragmentos de código del prototipo" : "";
    body.push(new Paragraph({ children: [new PageBreak()] }));
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(clean(h2[2]))] }));
    continue;
  }
  const h3 = l.match(/^### (.*)/);
  if (h3) {
    section = clean(h3[1]);
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(section)] }));
    continue;
  }
  if (inSection === 0) continue; // cabecera del md: ya cubierta por las instrucciones
  if (/^- /.test(l)) { body.push(new Paragraph({ numbering: { reference: "bullets", level: 0 }, spacing: { after: 80 }, children: runs(l.slice(2)) })); continue; }
  if (/^ {2,}- /.test(l)) { body.push(new Paragraph({ numbering: { reference: "bullets", level: 1 }, spacing: { after: 60 }, children: runs(l.trim().slice(2)) })); continue; }
  if (/^---/.test(l) || !l.trim()) continue;
  if (inSection === 4 && !section) section = "Anexo: fragmentos de código del prototipo";
  body.push(P(runs(l)));
}
flushTable();

const doc = new Document({
  creator: "Huequitas Trust", title: "Figuras para el documento de tesis",
  styles: {
    default: { document: { run: { font: FONT, size: 24 } } },
    paragraphStyles: [
      { id: "Title", name: "Title", basedOn: "Normal", run: { font: FONT, size: 36, bold: true }, paragraph: { spacing: { before: 0, after: 120 }, keepNext: true } },
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 30, bold: true, color: "1F3864" }, paragraph: { spacing: { before: 240, after: 160 }, keepNext: true, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: FONT, size: 26, bold: true, color: "2F5496" }, paragraph: { spacing: { before: 280, after: 120 }, keepNext: true, outlineLevel: 1 } },
    ],
  },
  numbering: { config: [{ reference: "bullets", levels: [
    { level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } },
    { level: 1, format: LevelFormat.BULLET, text: "◦", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1440, hanging: 360 } } } },
  ] }] },
  sections: [{
    properties: { page: { size: { width: PAGE_W, height: PAGE_H }, margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 18 })] })] }) },
    children: body,
  }],
});
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(OUT, b); console.log("ok", OUT, (b.length / 1e6).toFixed(1) + " MB", "figuras anexo:", annexN); });
