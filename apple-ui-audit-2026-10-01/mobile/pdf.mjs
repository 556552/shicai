function tinyPdfBuffer(label, pageCount = 1, pageHeight = 240) {
  const count = Math.max(1, pageCount);
  const pageIds = Array.from({ length: count }, (_, index) => 4 + index * 2);
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    `2 0 obj
<< /Type /Pages /Kids [${pageIds.map(
      (id) => `${id} 0 R`
    ).join(" ")}] /Count ${count} >>
endobj
`,
    "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
  ];
  for (let index = 0; index < count; index += 1) {
    const pageId = 4 + index * 2;
    const contentId = pageId + 1;
    const topY = Math.max(80, pageHeight - 80);
    const bottomOffset = Math.max(80, topY - 40);
    const stream = `BT /F1 18 Tf 48 ${topY} Td (${label} ${index + 1} top) Tj 0 -${bottomOffset} Td (${label} ${index + 1} bottom) Tj ET`;
    objects.push(
      `${pageId} 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 ${pageHeight}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>
endobj
`,
      `${contentId} 0 obj
<< /Length ${Buffer.byteLength(stream, "latin1")} >>
stream
${stream}
endstream
endobj
`
    );
  }
  let content = "%PDF-1.4\n";
  const offsets = objects.map((object) => {
    const offset = Buffer.byteLength(content, "latin1");
    content += object;
    return offset;
  });
  const xrefOffset = Buffer.byteLength(content, "latin1");
  const xref = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.map((offset) => `${offset.toString().padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    "startxref",
    `${xrefOffset}`,
    "%%EOF"
  ].join("\n");
  return Buffer.from(`${content}${xref}
`, "latin1");
}
export {
  tinyPdfBuffer
};
