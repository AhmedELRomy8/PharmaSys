export const reportSections = {
  summary: ["Sales and gross profit", "المبيعات ومجمل الربح"],
  payments: ["Payment methods", "طرق الدفع"],
  daily: ["Daily sales", "المبيعات اليومية"],
  weekly: ["Weekly sales", "المبيعات الأسبوعية"],
  sold: ["Sold items", "الأصناف المباعة"],
  received: ["Purchase invoice lines", "أصناف فواتير الشراء"],
  customer_returns: ["Sales return items", "أصناف مرتجعات البيع"],
  supplier_returns: ["Purchase return items", "أصناف مرتجعات الشراء"],
  stock: ["Current stock on hand", "أرصدة المخزون الحالية"],
  movements: ["Money movements", "حركات الأموال"],
  handovers: ["Drawer handovers", "تسليمات الأدراج"],
} as const;
export type ReportSection = keyof typeof reportSections;
