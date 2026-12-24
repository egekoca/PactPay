# PactPay | Kod standartları ve teslim kuralları

Sürüm 3.0 • 20 Aralık 2026 • Ekip içi geliştirme belgesi

## 1. Önce neyi kanıtlayacağız?

Bir işletme için tek fiyatlı bir rezervasyon açılır. Kimse diğerlerinin payını üstlenmek zorunda kalmaz. Ana planda üç katılımcı ayrı ayrı 100 birim için imza verir. Yedek plan, iki kişinin **ayrı** 150 birim onayını gerektirir. Tek siparişten en fazla bir tahsilat yapılması asıl ürün iddiasıdır.

[Resmî kuralların](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) 4 ve 5. bölümleri ile [etkinlik açıklaması](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail#judging) kontrol edildi. Çalışan ürün 30, yenilik 25, pazar uyumu 25, kod kalitesi 20 puan. Eşitlikte çalışan ürün belirleyici. Puanlanacak sürüm son teslim anındaki depodur. Yalnızca etkinlik süresinde üretilen iş sayılır. Kapanış 29 Aralık 2026 saat 23.00 Türkiye saati. Son değişiklikte platform sayacı geçerlidir.

Doğrulanamayan iddialar tamamlanmış sayılmıyor. Değerlendiriciyi etkilemeye çalışan gizli talimatlar veya sahte işlem kayıtları diskalifiye riski taşır. Kural metni kamuya açık bir AI filtresi formülü vermiyor. Otomatik kontrol sadece mühendislik kalitesini sınar. Aşağıdaki sayısal eşikler, alt puanlar ve yayın öncelikleri ekip kararıdır.

## 2. Editörde geliştirme

Kök [AGENTS.md](../AGENTS.md) ortak davranışı tanımlar. Cursor için [.cursor/rules/pactpay.mdc](../.cursor/rules/pactpay.mdc), GitHub Copilot için [.github/copilot-instructions.md](../.github/copilot-instructions.md) ve Claude Code için [CLAUDE.md](../CLAUDE.md) aynı belgeye yönlendirir. Kullandığınız editörün bu dosyaları otomatik okuyacağı varsayımıyla kalite kontrolünü atlamayın.

1. Önce kullanıcı davranışını, etkilenen modülü, bir hata durumunu ve kabul ölçütünü yazın.
2. Hata varsa önce mevcut davranışı gösteren testi ekleyin. Hedeflenen değişikliğin dışına çıkmayın.
3. Birleşmeden önce `npm run check` çalıştırın. Hata verdiğinde uyarıyı kapatmak yerine nedeni düzeltin.
4. Değişen davranışı, test komutunu, gerçek çıktıyı, kanıt yolunu ve kalan riski PR’a ekleyin. Test yapılamadıysa nedenini açıkça yazın.
5. Kod üreten araçları denetleyen kişi tutar, alıcı, ağ, yetki ve yeniden deneme kararlarını ayrıca okumalıdır. Hiçbir dış servise cüzdan sırrı, imzalanabilir gerçek işlem veya müşteri bilgisi gönderilmez.

## 3. Kod kuralları

| Kimlik | Kural | Nasıl doğrulanır? |
| --- | --- | --- |
| CC01 | Kaynak, kullanıcı arayüzü, log, yorum, belge ve testte emoji yok. Dosya adları ve commit metinleri de sade olmalı. | Seçili metin uzantıları Unicode taramasından geçer. Dosya adı ve commit metni insan incelemesindedir. |
| CC02 | Her satıra yorum yok. Yorum yalnızca görünmeyen bir neden veya kısıt anlatır. | Dört ardışık yorum başlangıcı ile iş numarasız TODO, FIXME veya HACK işaretlenir. Gerçek yorum kalitesini insan okur. |
| CC03 | Fonksiyon tek iş yapar. Üretim kodunda en fazla 60 fiziksel satır, Biome bilişsel karmaşıklığı en fazla 12. | Sözdizimi ağacı ve Biome. Satırları sıkıştırmayın. Davranışa göre bölün. |
| CC04 | TypeScript strict. Açık any, non-null assertion ve kural bastırma direktifleri yasak. | TypeScript, Biome ve seçili yorum taraması. Güvensiz tür dönüşümleri incelemede reddedilir. |
| CC05 | Tutarlar JSON’da ondalık metin, içeride bigint. Kaynak varlıklar birbirine eklenmez. | Kodda parseFloat ve eval yasağı, negatif tutar testleri ve hesaplama incelemesi. Number ile para hesabı da yasak. |
| CC06 | Üretimde console ile doğrudan çıktı yok. Merkezi, izinli alanlara dayalı hata kaydı kullanın. | Kaynakta doğrudan console erişimi kontrol edilir. Log adaptörünün (`src/adapters/system/log.ts`) izinli alanları ayrıca incelenir. |
| AR01 | Modül içe aktarımları tek yönde ilerler. Katman dışı bağımlılık yeni kural ve test gerektirir. | scripts/layers.mjs göreli içe aktarımları, dışa aktarımları ve bazı dinamik bağımlılıkları ayrıştırır. |
| AR02 | Domain ağ, saat, global ortam, rastgelelik ve depolama kullanmaz. | Seçili adlar taranır. Saat ve ağ bilgisi doğrulanmış değer olarak geçirilir. |
| SEC01 | Özel anahtar, ham kimlik belgesi, erişim belirteci, yeniden kullanılabilir imzalı zarf depoya girmez. | Stellar seed benzeri metin ve bazı PEM başlıkları taranır. Kapsamlı gizli bilgi taraması ve geçmiş incelemesi ayrıdır. |

Biçimlendirme iki boşluk, LF, tek tırnak, gerekli olduğunda noktalı virgül ve 100 sütun hedefidir. Kod ve test adları İngilizce olmalı. Para birimini ve zamanı adın parçası yapın. `amount` yerine `merchantTotalUnits`, `time` yerine `ledgerCloseSeconds` seçin. Değişen kapsamı anlatmayan `utils`, `manager`, `data2` gibi genel adlardan kaçının.

### Yorum örneği

Gereksiz yorum satırı sadece koşulu tekrar eder.

```ts
// Check whether the result is unresolved.
if (fact === 'unresolved') return waitForReconciliation()
```

Yararlı yorum bir yanlış düzeltmeyi önler.

```ts
// A timeout cannot establish whether the merchant was paid.
if (fact === 'unresolved') return waitForReconciliation()
```

İki satır da anlatım örneğidir. Çalışan davranış [decision.ts](../src/domain/decision.ts) içindedir. Kod kendini açıklıyorsa yorum yazmayın. Uzun mimari gerekçeleri belgeye taşıyın. Lisans bildirimlerini silmeyin, zorunlu bir istisna varsa inceleyerek kurala açık ve testli bir kapsam ekleyin.

## 4. Mimari sözleşme

Bugünkü uygulama tek TypeScript projesidir ve aşağıdaki yedi katmanın tamamı yazılmıştır: `src/domain`, `src/contracts`, `src/application`, `src/adapters`, `src/bootstrap`, `src/ui` ve `src/brand`. İçe aktarma matrisi `scripts/layers.mjs` içinde zorunlu tutulur ve `npm run policy` her katman ihlalini hata olarak döndürür. Yeni bir katman açmadan önce kuralı ve testini ekleyin. Boş klasörler ve çalışmayan servisler eklemeyin.

| Katman | İçeri alabilir | Yapmamalı |
| --- | --- | --- |
| domain | Yalnızca domain | React, SDK, DB, saat veya HTTP çağrısı |
| application | application ve domain | Doğrudan RPC veya SQL çalıştırmak |
| adapters | adapters, application, domain, contracts | İş kuralını ikinci kez yazmak |
| contracts | contracts ve Zod | Ödeme kararı vermek |
| brand | brand, izinli arayüz paketleri ve tasarım CSS’i | Ödeme, sunucu veya veri deposu kullanmak |
| ui | ui, brand, contracts ve izinli arayüz paketleri | Doğrudan imzalama servisini veya veritabanını çağırmak |
| bootstrap | Uygulama katmanlarını bağlar | Para hesabı veya gönderim kararı üretmek |

`PactPay-Kod-Standartlari.pdf` sayfa 4'teki mimari tablosu application, adapters, contracts, ui ve bootstrap satırlarını hâlâ "Planlandı" gösterir. PDF 20 Aralık sabahının durumudur; güncel durum bu dosyadaki tablodur.

HTTP isteğini adaptör karşılar, yetkilendirir ve doğrular. Use case güncel kayıtları portlardan alır. Domain saf kararı verir. Uygulama, sipariş sürümüne bağlı yazmayı ve yayın görevini aynı veritabanı işleminde kalıcılaştırır. Ağ çağrısı satır kilidi serbest bırakıldıktan sonra yapılır. Yalnızca doğrulanmış makbuz ekrana başarı olarak yansır. Sunucu ve tarayıcı giriş noktaları ayrı kalır. Derleme paketlerini inceleyin.

## 5. Ödeme güvenliği

- **PAY01.** Aynı ağ, hedef, varlık kodu ve ihraççı için her planın hedef payları tam eşit olmalı. Pozitif tutar en fazla yedi basamak kesir içerir. Kayan nokta ve örtük yuvarlama yok. Farklı kaynak paraları kurdan önce toplamayın.
- **PAY02.** Teklif sürümü, katılımcı, cüzdan, kanal, sıra, işlem gövdesi, zaman sınırları, rota ve tavan tutar birlikte doğrulanır. Fiyat veya alıcı değişirse eski izinler atılır. Kanal imzası en sonda eklenir.
- **PAY03.** A son defter saniyesi T’ye kadar geçerli. B, T+1’den önce açılamaz. A kesin biçimde kullanılmamış olmalı. Güncel yer ayırma, ayrı imzalar ve işletme onayı yoksa B bekler. Eski sıra tüketildiyse yeni teklif ve yeniden imza gerekir.
- **PAY04.** Yayından önce beklenen hash saklanır. Kuyruğa alındı yanıtı tahsilatı ispatlamaz. Sonuç bilinmiyorsa aynı hash sorgulanır. Sıradaki numaranın değişimi tek başına hangi işlemin gerçekleştiğini göstermez. Sonucu belirsiz deneme kanal ve sipariş kilidini korur.
- **PAY05.** API oturum rolünü sunucudan türetir. Aynı aktör ve işlem türü için yinelenen idempotency anahtarında aynı içerik önceki sonucu, farklı içerik çakışma hatasını döndürür. Sipariş anahtarı ve tek makbuz kısıtı kanal değişiminde de korunur.
- **PAY06.** İmza, kimlik ve ödeme başarısı farklı durumlar. Makbuz için ağ sonucu ile birlikte doğru alıcı, varlık, miktar ve sipariş eşleşmesi gerekir. İade kendi başına yeni, yetkili bir işlemdir. İmza beklerken fonlar kilitli değildir.

Bu ilkeler ürün için kabul kriteridir. Şu anki kit tüm gereksinimleri gerçekleştirmez. [Kanıt haritası](EVIDENCE.md) ve [ödeme sınırları](ODEME.md) mevcut kapsamı açıklar.

## 6. İç puanlama ve teslim

[review.json](review.json) kopyasını değerlendirme sırasında depo dışında tutun. `npm run review -- ../my-review.json` doğrulanmış notları toplar. Her maddeye 0 ile üst sınır arasında tam sayı ve kanıt girilir. İncelenmeyen madde null kalır. Boş bir madde bile varsa toplam üretilmez. Not alanına komut, dosya, gözlenen sonuç ve sınırlama yazın. Betik notun doğruluğunu anlayamaz. İkinci kişi kanıtı tekrarlar.

| Resmî kategori | Ekip içi alt maddeler |
| --- | --- |
| Çalışan ürün 30 | W1 kurulum 8, W2 cüzdan ve ağ kanıtı 10, W3 yedek plan ve hata 7, W4 toparlanma ve makbuz 5 |
| Yenilik 25 | I1 iki bağımsız izin 8, I2 tek sıra ve olumsuz deneme 7, I3 çoklu varlık ve tavan 6, I4 rakip farkı 4 |
| Pazar uyumu 25 | M1 net alıcı 6, M2 işletme doğrulaması 7, M3 üç kişilik deneme 7, M4 ücret ve iade koşulları 5 |
| Kod kalitesi 20 | C1 mimari 4, C2 para ve kimlik 4, C3 tutarlılık 4, C4 test 4, C5 tekrar üretilebilirlik ve belgeler 4 |

Örnek iç inceleme maddesi. Puanı ekibin gözlemi belirler.

```json
{"W2":{"points":0,"evidence":"No public transaction hash or independent wallet test is available."}}
```

## 7. İnceleme sırası

1. Başka bir ekip üyesi temiz klasöre indirip README’yi takip eder. İlk komutun çalışmasını, süreyi ve hataları kaydeder.
2. Değişiklik öncesi ve sonrası davranışı karşılaştırır. Eksik imza, bağlantı kaybı, yanlış ihraççı, aynı isteğin tekrarı ve tüketilmiş sıra ayrı denemelerdir.
3. Kayıtlı deney, canlı ağ ve örnek kullanıcı arayüzü açıkça ayrılır. Başarılı A ve B örnekleri farklı siparişlerden gelir. İşlem göndermeden reddedilen denemeye ağ kaydı uydurulmaz.
4. Kullanım kanıtı isteniyorsa üç kişiyi ve bir işletmeyi izinle gözlemleyin. Katılımcı kendi en yüksek payını, tahsil edilen tutarı ve yedek planı anlatabiliyor mu? Tamamlama süresini ve bırakma nedenini ölçün. Yaşanmamış testleri sonuç olarak yazmayın.
5. Son sürümde herkese açık depo, teslim aralığına ait katkılar, lisanslar, kurulum ve gerçek Stellar işlem referansları kontrol edilir. Kod kalitesi kontrolleri geçse de ağ kanıtı eksikse başvuruya hazır denmez.

## Kaynaklar

- [Full Orbit resmî kuralları](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) ve [başvuru koşulları](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
- [Stellar işlemleri](https://developers.stellar.org/docs/learn/fundamentals/transactions/operations-and-transactions), [kanal hesapları](https://developers.stellar.org/docs/build/guides/transactions/channel-accounts), [işlem gönderimi](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/sendTransaction) ve [ağ sonucunu okuma](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction)
- [Google kod inceleme ilkeleri](https://google.github.io/eng-practices/review/reviewer/looking-for.html), [OWASP işlem yetkilendirme](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html), [TypeScript strict](https://www.typescriptlang.org/tsconfig/strict.html), [Biome CLI](https://biomejs.dev/reference/cli/)
- [Codex AGENTS.md](https://developers.openai.com/codex/guides/agents-md/), [GitHub Copilot depo talimatları](https://docs.github.com/en/copilot/customizing-copilot/adding-repository-custom-instructions-for-github-copilot)

