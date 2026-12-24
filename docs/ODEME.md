# Karar fonksiyonunu nasıl bağlayacağız?

Girdileri imza veya tarayıcı beyanından doğrudan almayın. Uygulama sunucusu güvenilir depo ve ağ sorgularıyla hepsini yeniden türetsin. `unused` yalnızca sonucu belirsiz bir gönderim yoksa, varsa önceki tam imzalı zarfın artık yayımlanamayacağı kesinleşmişse ve kanal sıra numarası doğrulanmışsa kullanılabilir. Şüpheniz varsa `unresolved` kullanın. `ledgerFresh` kapanmış bir Stellar defterinin güncel bilgisine dayanır. Aşağıdaki örneklerin doğrulanması entegrasyon katmanına aittir.

1. Planlar aynı ağ, kanal, sonraki sıra numarası, alıcı, hedef varlık ve sipariş tutarını taşır. Varyantların işlem gövdeleri farklıdır. Teklifin imzalı döviz üst sınırı, ayrı kur denetimi ve ödeme planı son süreleri bilinir.
2. `signedByAllPayers` her beklenen cüzdanın kendi planı için imzasını doğrular. Kanal imzası burada sayılmaz. Bir hesabın farklı işlemlerdeki yetkisini genelleştirmeyin. MVP yalnızca beklenen basit imza düzenini kabul eder.
3. Yedek plan opsiyoneldir. B için hazır imzalar ile işletmenin güncel müsaitlik onayı ayrı kontrollerdir. İlk planın süresi dolduktan sonra karar için son defter okunur. Herhangi bir yayın belirsizliğinde kanal ve sipariş dondurulur.
4. `prepare_channel_signature` yalnızca kilitli bir deneme için imza hazırlığına izin verir. Bu sonuç kesin ödeme anlamına gelmez. Gerçek yayın öncesi aynı sürümle veri tabanında koşullu durum değişimi, imza servisi yetki denetimi ve güncel işlem özeti doğrulaması gerekir.
5. `rebuild` yeni imza toplamayı gerektiren bir kullanıcı kararıdır. Otomatik yeni tahsilat yetkisi değildir. `stop` yerel politika sonucudur. Önceden dağıtılmış, tam imzalı, süresi dolmamış XDR’ı ağda geçersiz kılamaz.

## Veritabanı sınırı

Tablolar `db/schema.sql` içinde. Ödeme dağılımı, katılımcılar, davetler, yayın işleri ve sipariş başına tek iade kaydı tutulur. Şifreli zarf saklama ve iade denemelerinin geçmişi yoktur. SQL taklit veriyle kontrol edildi. SQL’in tek başına işlem gövdesi, geçerli imza, gerçek ödeme veya iptal garantisi yoktur.

Sipariş ve deneme durumlarını ayrı tutun. Sipariş ve aktif deneme üzerinde kısa bir veritabanı işlemi kullanın. Önce kilitleyin, sürümü ve canlı denemeyi doğrulayın. Hazır olduğunda `SIGNING` ve tekil görevi aynı işlemde kaydedip işlemi kapatın. Ağ çağrısı boyunca satır kilidi tutmayın. Aynı kanala ikinci aktif deneme atamayın. Yayın görevini alırken sürümü tekrar karşılaştırın. Kanal imzasından önce son politika kontrolünü yapın. Değişmez imzalı zarfı ve beklenen hash’i yayın öncesi erişimi kısıtlı biçimde kaydedin. Beklenmeyen çöküşte hash ile uzlaştırın. Başarılı durumda siparişi, tekil makbuzu ve outbox olayını aynı veritabanı işleminde yazın.

Hiç yayımlanmamış A, B penceresine geçerken aynı deneme sürümünde kalır. Deneme seviyesinde EXPIRED yalnızca hiçbir plan artık işleme alınamıyorsa ve açık yayın belirsizliği yoksa geçerlidir. `UNKNOWN` için süre doldu diye eski hakları otomatik serbest bırakmayın. Belirli bir sipariş için daha önce ödenmiş kaydın üzerine yeniden deneme açılmasını servis katmanında engelleyin.

## Bugün kodda ne var?

Karar fonksiyonu artık uygulamaya bağlı. `src/application/facts.ts` bağlamı yalnızca sunucunun
doğruladığı bilgilerden kurar: `ledgerFresh` Horizon’un son kapanan defterinin yaşına bakar,
`sourceSequenceMatches` kanal hesabının güncel sıra numarasını denemenin sıra numarasıyla
karşılaştırır, `spendable` ve `recipientsReady` ise ödeyen bakiyeleri ile alıcının güven hattını
okur. Hiçbiri istemci beyanından gelmez.

| İlke | Nerede uygulanıyor? | Kanıt |
| --- | --- | --- |
| PAY01 | `src/domain/terms.ts` iki planın hedef toplamını tam eşitler | `tests/domain/terms.test.ts` |
| PAY02 | `src/adapters/stellar/signatures.ts` imzayı tek gövde özetine bağlar | `tests/application/flow.test.ts` |
| PAY03 | `src/domain/windows.ts` B’yi T+1’de açar, `plans.ts` zaman sınırlarını yazar | Testnet senaryo 1 ve 2 |
| PAY04 | `src/application/publish.ts` yayından önce hash’i kaydeder, belirsizlikte kilitler | `tests/application/flow.test.ts` |
| PAY05 | `src/bootstrap/routes/merchant.ts` ve `requests` tablosu | `tests/api/http.test.ts` |
| PAY06 | `src/domain/receipt.ts` yalnızca doğrulanmış krediyle makbuz üretir | Canlı demo kaydı |

Veritabanı kısmi indeksleri bir sipariş için tek canlı deneme, bir ağ ve kanal çifti için tek meşgul
kanal, bir sipariş için tek mutabakat ve bir deneme için tek yayın işi tutar. `UNKNOWN` bu
kısıtlarda canlı sayılır, bu yüzden sonucu bilinmeyen bir gönderim kanalı serbest bırakmaz.

İade işletme ekranından ve API üzerinden çalışır, Testnet’te denendi. Kısmi iade yoktur. Oturumlar imzalı
çerezdir. `PACTPAY_SESSION_SECRET` verilmezse anahtar süreç başına rastgele üretilir ve sunucu
yeniden başlayınca açık oturumlar düşer.

Hâlâ eksik olanlar: kalıcı şifreli zarf deposu, çoklu süreç PostgreSQL yarış testi, çoklu imzalı
hesap desteği ve kur rotası için bağımsız fiyat kaynağı.
