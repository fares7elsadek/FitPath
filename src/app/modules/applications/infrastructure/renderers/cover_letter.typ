#let data = json("letter_data.json")

#set page(
  paper: "a4",
  margin: (top: 2.2cm, bottom: 2.2cm, left: 2.3cm, right: 2.3cm),
)

#set text(
  font: ("Source Sans 3", "Lato", "Open Sans", "Noto Sans"),
  size: 10.5pt,
  fill: rgb("#1a1a1a"),
)

#set par(
  justify: true,
  leading: 0.72em,
  spacing: 1.05em,
)

#for block in data.blocks {
  par(block.map(line => [#line]).join(linebreak()))
}
