import { bi, prefs } from "./preferences";
import { englishDigits } from "./digits";

export async function printDocument(
  kind: "label" | "receipt" | "report",
  element: Element | null,
  automatic = false,
) {
  if (!element) throw new Error(bi("Nothing to print.", "لا يوجد مستند للطباعة."));
  if (document.getElementById("print-job")) {
    throw new Error(bi("Another print job is in progress.", "هناك مستند آخر قيد الطباعة."));
  }
  const job = document.createElement("article");
  job.id = "print-job";
  job.dataset.kind = kind;
  const size =
    kind === "label"
      ? prefs.labelSize
      : kind === "receipt"
        ? prefs.receiptSize
        : "A4";
  job.dataset.paper = size;
  const [width, height] =
    size === "A4" ? [210, 297] : size.split("x").map(Number);
  job.style.setProperty("--paper-width", width + "mm");
  job.style.setProperty("--label-height", (height || 30) + "mm");
  job.append(element.cloneNode(true));
  // Convert free text on the print copy only, including old custom labels and headers.
  const texts = document.createTreeWalker(job, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const value = node.nodeValue ?? "";
    const display = englishDigits(value);
    if (display !== value) node.nodeValue = display;
  }
  const style = document.createElement("style");
  document.head.append(style);
  document.body.append(job);
  // Measure after the Arabic font is ready so the first thermal receipt fits its paper.
  await document.fonts.ready;
  const measured =
    Math.ceil((job.getBoundingClientRect().height * 25.4) / 96) + 6;
  const paperHeight = height || Math.max(45, measured);
  style.textContent = kind === "report" ? `
    @media print {
      @page {
        size: A4 portrait;
        margin: 11mm 10mm 15mm;
        @bottom-left {
          content: "PharmaSys";
          font: 700 9pt Arial;
          color: #354b51;
        }
        @bottom-right {
          content: counter(page) "  /  " counter(pages);
          font: 700 9pt Arial;
          color: #354b51;
          direction: ltr;
        }
      }
    }` : "@media print { @page { size: " + width + "mm " + paperHeight + "mm; margin:0 } }";
  document.body.classList.add("has-print-job");
  try {
    if (window.pharmasys?.print) {
      const deviceName =
        kind === "label"
          ? prefs.labelPrinter
          : kind === "receipt"
            ? prefs.receiptPrinter
            : "";
      await window.pharmasys.print({ deviceName, width, height: paperHeight, automatic, kind });
    } else {
      window.print();
    }
  } finally {
    document.body.classList.remove("has-print-job");
    job.remove();
    style.remove();
  }
}
