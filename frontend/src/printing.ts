import { prefs } from "./preferences";

export async function printDocument(
  kind: "label" | "receipt" | "report",
  element: Element | null,
) {
  if (!element || document.getElementById("print-job")) return;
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
  const style = document.createElement("style");
  document.head.append(style);
  document.body.append(job);
  const measured =
    Math.ceil((job.getBoundingClientRect().height * 25.4) / 96) + 6;
  const paperHeight = height || Math.max(45, measured);
  style.textContent =
    "@media print { @page { size: " +
    width +
    "mm " +
    paperHeight +
    "mm; margin:0 } }";
  document.body.classList.add("has-print-job");
  try {
    if (window.pharmasys?.print) {
      const deviceName =
        kind === "label"
          ? prefs.labelPrinter
          : kind === "receipt"
            ? prefs.receiptPrinter
            : "";
      await window.pharmasys.print({ deviceName, width, height: paperHeight });
    } else {
      window.print();
    }
  } finally {
    document.body.classList.remove("has-print-job");
    job.remove();
    style.remove();
  }
}
