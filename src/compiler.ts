import ts from "typescript"

export interface LowerInput { readonly fileName: string; readonly source: string }
interface Position { readonly line: number; readonly column: number; readonly length: number }
export interface Segment { readonly lowered: Position; readonly source: Position }
export interface LowerDiagnostic { readonly line: number; readonly column: number; readonly message: string; readonly code: string }
export interface LowerOutput { readonly code: string; readonly diagnostics: readonly LowerDiagnostic[]; readonly segments: readonly Segment[] }

const forms = {
  id: "export schema", value: "export schema", record: "export schema",
  store: "export schema database", contract: "export api", fault: "export schema error",
  query: "export effect function", command: "export effect function"
} as const
type Form = keyof typeof forms

// Let TypeScript disambiguate regexes from division after operators and
// control flow. The dialect's own "where" refinements are handled below.
function regexStarts(text: string): Set<number> {
  const starts = new Set<number>()
  if (!text.includes("/")) return starts
  const tree = ts.createSourceFile("slice.ts", text, ts.ScriptTarget.Latest)
  function visit(node: ts.Node) {
    if (ts.isRegularExpressionLiteral(node)) starts.add(node.getStart(tree))
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return starts
}

// Only tokens beginning a top-level line are candidates. In particular, prose inside
// block comments and SQL template text can start with the same words as a declaration.
function candidates(text: string): Set<number> {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, text)
  const positions = new Set<number>(), templates: number[] = []
  let depth = 0, previous = ""
  const regexes = regexStarts(text)
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if (token >= ts.SyntaxKind.FirstTriviaToken && token <= ts.SyntaxKind.LastTriviaToken) continue
    const slash = token === ts.SyntaxKind.SlashToken || token === ts.SyntaxKind.SlashEqualsToken
    if (slash && (previous === "where" || regexes.has(scanner.getTokenPos()))) token = scanner.reScanSlashToken()
    previous = scanner.getTokenText()
    if (token === ts.SyntaxKind.TemplateHead) { templates.push(depth); continue }
    if (token === ts.SyntaxKind.CloseBraceToken && templates.at(-1) === depth) {
      if (scanner.reScanTemplateToken(false) === ts.SyntaxKind.TemplateTail) templates.pop()
      continue
    }
    if (!depth && !templates.length && Object.hasOwn(forms, scanner.getTokenText())) positions.add(scanner.getTokenPos())
    if ([ts.SyntaxKind.OpenBraceToken,ts.SyntaxKind.OpenParenToken,ts.SyntaxKind.OpenBracketToken].includes(token)) depth++
    if ([ts.SyntaxKind.CloseBraceToken,ts.SyntaxKind.CloseParenToken,ts.SyntaxKind.CloseBracketToken].includes(token)) depth--
  }
  return positions
}

export function lower({ source }: LowerInput): LowerOutput {
  const starts = candidates(source), segments: Segment[] = [], diagnostics: LowerDiagnostic[] = []
  let offset = 0
  // Keep the separators themselves so mixed files round-trip and offsets stay
  // in the UTF-16 coordinates used by the scanner. A CRLF is one line break.
  const code = source.split(/(\r\n|[\r\n\u2028\u2029])/).map((line, part) => {
    const start = offset
    offset += line.length
    if (part % 2 === 1) return line
    const i = part / 2
    const m = /^(\s*)(\w+)([ \t]+)([A-Za-z_$][\w$]*)(.*)$/.exec(line)
    function copy(column: number, output: number, length: number, anchor = false) {
      if (length || anchor) segments.push({ source: { line: i+1, column: column+1, length },
        lowered: { line: i+1, column: output+1, length } })
    }
    if (!m || !starts.has(start + m[1].length)) { copy(0,0,line.length); return line }
    const [,indent,word,space,name,tail] = m
    const form = word as Form
    // Ordinary uses such as "const query = …" and "query instanceof X" keep their meaning.
    if (["in","instanceof","as","satisfies"].includes(name)) { copy(0,0,line.length); return line }
    const shape = form === "id" ? /^\s*(?:\/\/.*)?$/ :
      form === "value" ? /^\s*=/ : form === "query" || form === "command" ? /^\s*[(<]/ :
      form === "store" ? /^\s*\(/ : /^\s*\{/
    if (!shape.test(tail)) {
      diagnostics.push({ line:i+1, column:indent.length+1, code:"STACK1001", message:"Invalid " + word + " declaration" })
      return line
    }
    const prefix = indent + forms[form] + space
    const suffix = form === "id" ? " = brand string" : ""
    const src = indent.length + word.length + space.length
    copy(0,0,indent.length); copy(src,prefix.length,name.length)
    // Anchor the end after a generated id suffix even when there is no copied tail.
    copy(src+name.length,prefix.length+name.length+suffix.length,tail.length,!!suffix)
    return prefix + name + suffix + tail
  }).join("")
  return { code, diagnostics, segments }
}

export function sourceColumn(segments: readonly Segment[], line: number, column: number): number {
  let last: Segment | undefined
  for (const s of segments) {
    const p = s.lowered
    if (p.line !== line) continue
    if (column >= p.column && column < p.column + p.length) return s.source.column + column - p.column
    last = s
  }
  // Only the final boundary is an end-of-line position. Earlier gaps contain generated text.
  return last && column === last.lowered.column + last.lowered.length
    ? last.source.column + last.source.length : 1
}
