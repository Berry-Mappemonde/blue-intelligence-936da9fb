// Place-card export buttons (MATLAB script, reproduction notebooks) sit on the dark
// Meridian panels, but the document keeps the light shadcn tokens: there is no
// `dark` class on <html>, because that would also flip --accent-foreground and
// drop hover contrast on every ghost and outline button. Left as they are, the
// outline variant paints a white block under the light Meridian text (1.17:1)
// and the secondary variant a near-white block. These classes give export
// buttons the same surface as .m-btn-secondary instead (the tsunami okada85
// export already uses .m-btn-secondary directly). Other buttons keep their
// variant unchanged, and the focus ring stays the default ring-ring.
//
// Measured with the WCAG formula on the bi.css tokens:
//   rest   #ededed on #1f1f1f (m-fg on m-raised)   14.08:1
//   hover  #ededed on #252525 (m-fg on m-selected) 13.09:1
//   focus  ring #90a1b9 on the #161616 shell 6.88:1, on #1f1f1f 6.27:1
export const EXPORT_BUTTON_CLASS =
  "border border-m-line bg-m-raised text-m-fg shadow-none hover:bg-m-selected hover:text-m-fg";
