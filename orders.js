// Fictional open orders, standing in for a print shop's own order system. Keyed by order number.
// cutoff is when production needs the file and the approval by. sameDay is the hour, for a cutoff on the day of the demo.
// day is the due date for the calendar, file is the approved file.
// print is what a customer's PDF is compared with, for orders that can get a new file.
globalThis.PRINT_ORDERS={
 4821:{day:'2026-12-15',file:'mugs-v1.pdf',unit:'כוסות',quantity:250,facts:[['מוצר','כוסות קרמיקה, הדפסה בצבע אחד']],due:'יום שלישי, 15.12',cutoff:{text:'יום שני, 14.12, 10:00'},version:1},
 4790:{day:'2026-12-17',file:'booklet-v1.pdf',unit:'חוברות',quantity:500,facts:[['מידה','24 עמודים בגודל A5'],['נייר','כרומו 130 גרם']],due:'יום חמישי, 17.12',cutoff:{text:'יום שלישי, 15.12, 12:00'},version:1,
  print:{text:'חוברת של 24 עמודים בגודל A5',size:[148,210],pages:24,booklet:true}},
 4802:{day:'2026-12-14',file:'flyer-v1.pdf',unit:'עלונים',quantity:2000,facts:[['מידה','שני צדדים בגודל A5'],['נייר','כרומו 170 גרם']],due:'יום שני, 14.12',cutoff:{text:'היום, 13.12, 10:50',sameDay:'10:50'},version:1,
  print:{text:'עלון של שני עמודים בגודל A5',size:[148,210],pages:2,booklet:false}},
 5120:{day:'2026-12-20',file:'pens-v1.pdf',unit:'עטים',quantity:300,facts:[['מוצר','עט כחול, לוגו בצבע אחד']],due:'יום ראשון, 20.12',cutoff:{text:'יום רביעי, 16.12, 12:00'},version:1},
 4777:{day:'2026-12-15',file:'leaflet-v1.pdf',unit:'עלונים',quantity:1000,facts:[['מידה','שני צדדים בגודל A5'],['נייר','כרומו 130 גרם']],due:'יום שלישי, 15.12',time:'14:00',version:1},
 4815:{day:'2026-12-16',file:'poster-v1.pdf',unit:'פוסטרים',quantity:60,facts:[['מידה','צד אחד בגודל 50 על 70 ס״מ']],due:'יום רביעי, 16.12',version:1}
};
