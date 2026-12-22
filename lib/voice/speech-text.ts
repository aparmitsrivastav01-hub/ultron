/**
 * Turns model reply text into plain speech.
 *
 * Models often answer with markdown (`**bold**`, bullet points, headings). A
 * voice reads those characters out loud — "asterisk asterisk" — so every reply
 * is flattened to plain sentences before it is sent to the speech service.
 * The reply text shown on screen is untouched.
 */
export function toSpeakableText(input: string): string {
  let text = input;

  // Code fences: keep the contents, drop the fence markers.
  text = text.replace(/```[a-zA-Z0-9_+-]*\n?/g, " ");
  // Inline code backticks.
  text = text.replace(/`+/g, "");
  // Images and links: speak the label, never the URL.
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  // Bold, italic and strike markers, including nested runs.
  text = text.replace(/(\*\*\*|\*\*|__|~~)/g, "");
  text = text.replace(
    /(^|[\s(])[*_](?=\S)([^*_\n]*?)[*_](?=$|[\s).,;:!?])/g,
    "$1$2",
  );
  // Headings and block quotes.
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  text = text.replace(/^\s{0,3}>\s?/gm, "");
  // Horizontal rules.
  text = text.replace(/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/gm, " ");
  // Bullet and numbered list markers.
  text = text.replace(/^\s*[-*+•]\s+/gm, "");
  text = text.replace(/^\s*\d{1,3}[.)]\s+/gm, "");
  // Table pipes, then any asterisk the rules above did not catch.
  text = text.replace(/\|/g, " ");
  // "2 * 3" reads as "2 times 3" instead of a dropped symbol.
  text = text.replace(/(\d)\s*\*\s*(\d)/g, "$1 times $2");
  text = text.replace(/\*/g, " ");
  // Standalone underscores used as emphasis.
  text = text.replace(/(^|\s)_+(?=\s|$)/g, " ");

  return text.replace(/\s+/g, " ").trim();
}
