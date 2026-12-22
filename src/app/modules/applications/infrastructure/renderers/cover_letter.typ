#let data = json("letter_data.json")

#set page(
  paper: "a4",
  margin: (top: 2cm, bottom: 2cm, left: 2.2cm, right: 2.2cm),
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

// Header block matching clean RenderCV typography
#block(width: 100%)[
  #text(size: 20pt, weight: "bold", fill: rgb("#0f172a"))[#data.sender_name]
  #if data.sender_title != none and data.sender_title != "" [
    #linebreak()
    #text(size: 11pt, fill: rgb("#475569"))[#data.sender_title]
  ]
  #let contact_items = ()
  #if data.sender_location != none and data.sender_location != "" {
    contact_items.push(data.sender_location)
  }
  #if data.sender_email != none and data.sender_email != "" {
    contact_items.push(data.sender_email)
  }
  #if data.sender_phone != none and data.sender_phone != "" {
    contact_items.push(data.sender_phone)
  }
  #for link_item in data.sender_links {
    if link_item != "" {
      contact_items.push(link_item)
    }
  }
  #if contact_items.len() > 0 [
    #v(4pt)
    #text(size: 9pt, fill: rgb("#475569"))[#contact_items.join("  •  ")]
  ]
]

#v(4pt)
#line(length: 100%, stroke: 0.75pt + rgb("#cbd5e1"))
#v(14pt)

// Date & Recipient
#if data.date != none and data.date != "" [
  #text(size: 9.5pt, fill: rgb("#475569"))[#data.date]
  #v(10pt)
]

#block[
  #text(weight: "semibold")[#data.recipient_name]
  #linebreak()
  #text[#data.company_name]
  #if data.company_location != none and data.company_location != "" [
    #linebreak()
    #text(fill: rgb("#475569"))[#data.company_location]
  ]
]

#v(12pt)

// Subject line
#let subject_text = if data.subject != none and data.subject != "" {
  data.subject
} else if data.role_title != none and data.role_title != "" {
  "Application for " + data.role_title
} else {
  ""
}

#if subject_text != "" [
  #text(size: 11pt, weight: "bold", fill: rgb("#0f172a"))[Re: #subject_text]
  #v(12pt)
]

// Salutation
#text[#data.salutation]
#v(6pt)

// Body paragraphs
#for p in data.paragraphs [
  #par[#p]
]

#v(10pt)

// Closing & Signature
#text[#data.closing]
#v(14pt)
#let sig = if data.signature != none and data.signature != "" {
  data.signature
} else {
  data.sender_name
}
#text(weight: "semibold", fill: rgb("#0f172a"))[#sig]
