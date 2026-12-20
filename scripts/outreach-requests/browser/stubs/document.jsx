// The quotation's PDF, as the real adapter makes it (lib/share/document.jsx build({ data, docType }) → File): here a tiny valid PDF with the
// same file name, because the real one loads the letterhead and the PDF maker over the network.
export default {
  label: "Document",
  async build({ data, docType }) {
    if (window.__pdfFail) throw new Error(window.__pdfFail);
    await new Promise((r) => setTimeout(r, window.__pdfDelay ?? 60));
    window.__pdfBuilt = (window.__pdfBuilt ?? 0) + 1;
    window.__pdfData = { docType, number: data.quotationNumber, client: data.clientName };
    const text = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n${"x".repeat(window.__pdfPad ?? 2000)}`;
    return new File([text], `${data.quotationNumber || "quotation"}.pdf`, { type: "application/pdf" });
  },
};
