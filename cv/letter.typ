// A letter of recommendation on the Institute of Forensic Sciences letterhead.
// Input: --input data=<json> written by scripts/cv-app/letters.ts (settings, date, re, salutation,
// blocks). The letter's content and the letterhead details live in private/letters/ (never in
// the repository); this file holds only the layout.
//
// Settings that change the look (private/letters/settings.yaml):
//   layout:            header (logo left, address right, rule) | centered | sidebar | footer
//   line_spacing:      as in Word: 1 = single, 1.15, 1.5 …
//   paragraph_space:   space between paragraphs, in lines (0.5 = half a line)
#let d = json(sys.inputs.data)
#let s = d.settings
#let layout = s.at("layout", default: "footer")
#let line-spacing = s.at("line_spacing", default: 1.15)
#let para-space = s.at("paragraph_space", default: 0.6)
#let navy = rgb("#002a5c")
#let sans = ("Helvetica Neue", "Helvetica", "Hanken Grotesk")
// Bembo's free counterpart (Cardo) if installed; otherwise a close book face
#let serif = ("Cardo", "Iowan Old Style", "Palatino")
#let small(body) = text(font: sans, size: 7.5pt, fill: navy, tracking: 0.02em, body)
#let contact-line = [#s.address.join("  ·  ") \ #s.email#if s.phone != "" [  ·  #s.phone]]
// allow a line break after the @ in narrow columns
#let email = s.email.replace("@", "@\u{200B}")

// Lines are measured like Word's: a line box of 1.2em is "single"; line_spacing multiplies it.
#let line-box = 1.2em
#set text(font: serif, size: 11pt, lang: "en", region: "ca", hyphenate: false, top-edge: 0.9em, bottom-edge: -0.3em)
#set par(justify: false, leading: line-box * line-spacing - 1.2em, spacing: line-box * line-spacing - 1.2em + line-box * para-space)

#set document(title: d.re, author: s.name)
#set page(
  paper: "us-letter",
  margin: if layout == "sidebar" { (top: 0.65in, bottom: 0.7in, left: 2.45in, right: 0.9in) }
    else if layout == "footer" { (top: 0.6in, bottom: 1.05in, left: 1in, right: 1in) }
    else { (top: 0.65in, bottom: 0.7in, left: 1in, right: 1in) },
  footer: context {
    let n = counter(page).final().first()
    let here = counter(page).get().first()
    if layout == "footer" and here == 1 {
      line(length: 100%, stroke: 0.4pt + navy)
      v(-0.3em)
      align(center, small[#set par(leading: 0.5em); #contact-line])
    } else if n > 1 {
      align(center, small[#here of #n])
    }
  },
)

// ---------- the letterhead
#if layout == "header" {
  grid(columns: (1fr, auto), align: (left + bottom, right + bottom),
    image(s.logo, width: 7.6cm),
    small[
      #set par(leading: 0.45em, spacing: 0.45em)
      #set text(top-edge: "cap-height", bottom-edge: "baseline")
      #s.address.join(linebreak()) \
      #s.email
      #if s.phone != "" [\ #s.phone]
    ],
  )
  v(0.2em)
  line(length: 100%, stroke: 0.4pt + navy)
  v(1.2em)
} else if layout == "centered" {
  align(center, image(s.logo, width: 8cm))
  v(0.3em)
  align(center, small[#set par(leading: 0.5em); #contact-line])
  v(0.1em)
  align(center, line(length: 40%, stroke: 0.4pt + navy))
  v(1.4em)
} else if layout == "sidebar" {
  // the logo spans the top; the contact details sit in the wide left margin
  place(top + left, dx: -1.45in, image(s.logo, width: 7.6cm))
  place(top + left, dx: -1.45in, dy: 1.25in, block(width: 1.2in, small[
    #set par(leading: 0.5em, spacing: 0.9em)
    #set text(top-edge: "cap-height", bottom-edge: "baseline")
    #text(weight: "bold")[#s.name] \
    #s.title
    #parbreak()
    #s.address.join(linebreak())
    #parbreak()
    #email
    #if s.phone != "" [\ #s.phone]
  ]))
  v(1.25in)
} else {
  // footer: only the logo at the top; the address and contact line sit in the page footer
  image(s.logo, width: 7.6cm)
  v(1.6em)
}

// ---------- the letter
#d.date
#v(0.4em)
#text(weight: "bold")[RE: #d.re]
#v(0.2em)
#d.salutation

#let runs(rs) = for r in rs { if r.i { emph(r.t) } else { r.t } }
#let show-block(b) = if "list" in b { list(indent: 1em, spacing: 0.4em, ..b.list.map(runs)) } else { par(runs(b.p)) }
#for b in d.blocks.slice(0, calc.max(0, d.blocks.len() - 1)) { show-block(b) }

// the last paragraph stays with the closing, so the signature never stands alone on a page
#block(breakable: false)[
  #if d.blocks.len() > 0 { show-block(d.blocks.last()) }
  #set par(leading: 0.35em, spacing: 0.35em)
  Sincerely,
  #v(0.1em)
  #image(s.signature, width: 2.6cm)
  #v(-0.55em)
  #s.name \
  #set text(size: 10.5pt)
  #s.title \
  #s.unit \
  #s.email#if s.phone != "" [ | #s.phone]
]
