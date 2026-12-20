# Karar fonksiyonunu nasıl bağlayacağız?

Girdileri imza veya tarayıcı beyanından doğrudan almayın. Uygulama sunucusu güvenilir depo ve ağ sorgularıyla hepsini yeniden türetsin. `unused` yalnızca sonucu belirsiz bir gönderim yoksa, varsa önceki tam imzalı zarfın artık yayımlanamayacağı kesinleşmişse ve kanal sıra numarası doğrulanmışsa kullanılabilir. Şüpheniz varsa `unresolved` kullanın. `ledgerFresh` kapanmış bir Stellar defterinin güncel bilgisine dayanır. Aşağıdaki örneklerin doğrulanması entegrasyon katmanına aittir.

1. Planlar aynı ağ, kanal, sonraki sıra numarası, alıcı, hedef varlık ve sipariş tutarını taşır. Varyantların işlem gövdeleri farklıdır. Teklifin imzalı döviz üst sınırı, ayrı kur denetimi ve ödeme planı son süreleri bilinir.
2. `signedByAllPayers` her beklenen cüzdanın kendi planı için imzasını doğrular. Kanal imzası burada sayılmaz. Bir hesabın farklı işlemlerdeki yetkisini genelleştirmeyin. MVP yalnızca beklenen basit imza düzenini kabul eder.
3. Yedek plan opsiyoneldir. B için hazır imzalar ile işletmenin güncel müsaitlik onayı ayrı kontrollerdir. İlk planın süresi dolduktan sonra karar için son defter okunur. Herhangi bir yayın belirsizliğinde kanal ve sipariş dondurulur.
4. `prepare_channel_signature` yalnızca kilitli bir deneme için imza hazırlığına izin verir. Bu sonuç kesin ödeme anlamına gelmez. Gerçek yayın öncesi aynı sürümle veri tabanında koşullu durum değişimi, imza servisi yetki denetimi ve güncel işlem özeti doğrulaması gerekir.
5. `rebuild` yeni imza toplamayı gerektiren bir kullanıcı kararıdır. Otomatik yeni tahsilat yetkisi değildir. `stop` yerel politika sonucudur. Önceden dağıtılmış, tam imzalı, süresi dolmamış XDR’ı ağda geçersiz kılamaz.

## Veritabanı sınırı

Tablolar örnektir. Ödeme dağılımı, katılımcılar, davet hakları, firma yetkisi, güvenilir kur kaynağı, kalıcı şifreli yayın kuyruğu ve iade denemelerinin geçmişi uygulamaya ayrıca eklenmeli. SQL taklit veriyle kontrol edildi. SQL’in tek başına işlem gövdesi, geçerli imza, gerçek ödeme veya iptal garantisi yoktur.

Sipariş ve deneme durumlarını ayrı tutun. Sipariş ve aktif deneme üzerinde kısa bir veritabanı işlemi kullanın. Önce kilitleyin, sürümü ve canlı denemeyi doğrulayın. Hazır olduğunda `SIGNING` ve tekil görevi aynı işlemde kaydedip işlemi kapatın. Ağ çağrısı boyunca satır kilidi tutmayın. Aynı kanala ikinci aktif deneme atamayın. Yayın görevini alırken sürümü tekrar karşılaştırın. Kanal imzasından önce son politika kontrolünü yapın. Değişmez imzalı zarfı ve beklenen hash’i yayın öncesi erişimi kısıtlı biçimde kaydedin. Beklenmeyen çöküşte hash ile uzlaştırın. Başarılı durumda siparişi, tekil makbuzu ve outbox olayını aynı veritabanı işleminde yazın.

Hiç yayımlanmamış A, B penceresine geçerken aynı deneme sürümünde kalır. Deneme seviyesinde EXPIRED yalnızca hiçbir plan artık işleme alınamıyorsa ve açık yayın belirsizliği yoksa geçerlidir. `UNKNOWN` için süre doldu diye eski hakları otomatik serbest bırakmayın. Belirli bir sipariş için daha önce ödenmiş kaydın üzerine yeniden deneme açılmasını servis katmanında engelleyin.


## Bugun kodda ne var?

Karar fonksiyonu artik uygulamaya bagli. `src/application/facts.ts` baglami yalnizca sunucunun
dogruladigi bilgilerden kurar: `ledgerFresh` Horizon'un son kapanan defterinin yasina bakar,
`sourceSequenceMatches` kanal hesabinin guncel sira numarasini denemenin sira numarasiyla
karsilastirir, `spendable` ve `recipientsReady` ise odeyen bakiyeleri ile alicinin guven hattini
okur. Hicbiri istemci beyanindan gelmez.

| Ilke | Nerede uygulaniyor? | Kanit |
| --- | --- | --- |
| PAY01 | `src/domain/terms.ts` iki planin hedef toplamini tam esitler | `tests/domain/terms.test.ts` |
| PAY02 | `src/adapters/stellar/signatures.ts` imzayi tek govde ozetine baglar | `tests/application/flow.test.ts` |
| PAY03 | `src/domain/windows.ts` B'yi T+1'de acar, `plans.ts` zaman sinirlarini yazar | Testnet senaryo 1 ve 2 |
| PAY04 | `src/application/publish.ts` yayindan once hash'i kaydeder, belirsizlikte kilitler | `tests/application/flow.test.ts` |
| PAY05 | `src/bootstrap/routes/merchant.ts` ve `requests` tablosu | `tests/api/http.test.ts` |
| PAY06 | `src/domain/receipt.ts` yalnizca dogrulanmis krediyle makbuz uretir | Canli demo kaydi |

Veritabani kismi indeksleri bir siparis icin tek canli deneme, bir ag ve kanal cifti icin tek mesgul
kanal, bir siparis icin tek mutabakat ve bir deneme icin tek yayin isi tutar. `UNKNOWN` bu
kisitlarda canli sayilir, bu yuzden sonucu bilinmeyen bir gonderim kanali serbest birakmaz.

Hala eksik olanlar: kalici sifreli zarf deposu, coklu surec PostgreSQL yaris testi, iade akisi,
coklu imzali hesap destegi ve kur rotasi icin bagimsiz fiyat kaynagi. Oturumlar bellekte tutulur ve
sunucu yeniden baslayinca dusser.
