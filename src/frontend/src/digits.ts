// Some values (phone numbers, lots and barcodes) arrive as text rather than numbers.
// Replace just the digit characters so leading zeros and all other text survive.
export function englishDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, digit => {
    const code = digit.charCodeAt(0);
    return String(code - (code >= 0x06f0 ? 0x06f0 : 0x0660));
  });
}
