import { englishDigits } from "./digits";

export function packageBarcode(input: string) {
  const code = englishDigits(input.trim());
  const gs1 = code.match(/^(?:\]d2|\]C1)?(?:\(01\)|01)(\d{14})/);
  if (gs1) return gs1[1].startsWith("0") ? gs1[1].slice(1) : gs1[1];
  return code;
}
