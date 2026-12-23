// JSON.stringify leaves "</script>" as it is, and a name typed into a row could end the block and start its own script.
export default function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />
}
