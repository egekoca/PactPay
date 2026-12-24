export const evidenceCopy = {
  tr: {
    title: 'Testnet kayıtları',
    scope:
      '20 Aralık 2026 · Ayrı rezervasyonlar, betikle oluşturulan cüzdanlar ve değeri olmayan PPUSD test varlığı.',
    A: 'Üç cüzdandan 100’er PPUSD çekildi. İşletme 300 PPUSD aldı. Aynı siparişte ikinci tahsilat isteği reddedildi.',
    B: 'Plan A’nın süresi doldu. İki cüzdan 150’şer PPUSD için ayrı imza verdi. İşletme 300 PPUSD aldı. Üçüncü cüzdanın bakiyesi değişmedi.',
    details: 'İşlem ayrıntıları',
    verify: 'Horizon ile doğrula',
    explorer: 'Stellar Expert’te aç',
    checking: 'Ağ kaydı okunuyor…',
    matched: 'Defter, işlem, ücret kanalı, alıcı, varlık ve paylar Horizon kaydıyla eşleşti.',
    mismatch: 'Horizon verileri arşivle eşleşmedi.',
    unavailable: 'Ağ kaydı okunamadı. Yalnızca arşiv gösteriliyor.',
  },
  en: {
    title: 'Testnet records',
    scope:
      '20 December 2026 · Separate bookings, script-generated wallets and a test asset with no value.',
    A: 'Three wallets paid 100 PPUSD each. The merchant received 300 PPUSD. The API refused a second collection on this order.',
    B: 'Plan A expired. Two wallets signed separately for 150 PPUSD each. The merchant received 300 PPUSD. The third balance stayed unchanged.',
    details: 'Transaction details',
    verify: 'Check with Horizon',
    explorer: 'Open in Stellar Expert',
    checking: 'Reading network records…',
    matched: 'Ledger, transaction, fee channel, recipient, asset and shares match Horizon.',
    mismatch: 'Horizon data differs from the archive.',
    unavailable: 'Network record unavailable. Showing the archive only.',
  },
} as const
