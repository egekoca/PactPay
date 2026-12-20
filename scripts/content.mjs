const symbols = /\p{Emoji_Presentation}|\p{Extended_Pictographic}|\uFE0F|\u20E3/u
const secret = /\bS[A-Z2-7]{55}\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/
const reviewOnly = /\.(?:[mc]?[tj]sx?|sql|css)$/
const looseNote = /^\s*(?:\/\/|--|\/\*)\s*(?:TODO|FIXME|HACK)\b(?!\s*\(PP\d+\))/
function commentIssues(file, lines) {
  const result = []
  let consecutive = 0
  const commentStart = file.endsWith('.sql') ? /^\s*(?:--|\/\*|\*)/ : /^\s*(?:\/\/|\/\*|\*)/
  for (const [index, line] of lines.entries()) {
    consecutive = commentStart.test(line) ? consecutive + 1 : 0
    if (consecutive === 4 || looseNote.test(line)) result.push(`CC02 ${file}#${index + 1}`)
  }
  return result
}

export function textIssues(file, text) {
  const lines = text.split(/\r?\n/)
  const result = reviewOnly.test(file) ? commentIssues(file, lines) : []
  for (const [index, line] of lines.entries()) {
    const at = `${file}#${index + 1}`
    if (symbols.test(line)) result.push(`CC01 ${at}`)
    if (secret.test(line)) result.push(`SEC01 ${at}`)
  }
  return result
}
