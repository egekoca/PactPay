# HTTP sözleşmesi

Bu uçlar `src/bootstrap/app.ts` ve `src/bootstrap/routes/` altında uygulandı. Oturum açan uçlar dışında her mutasyonda rol ve sipariş kapsamı denetlenir. İşletmenin kimliği oturumdan türetilir. Hatalar `status`, `code` ve `detail` alanlarıyla döner.

## Uçlar

| Yöntem ve yol | Kim | İşlev |
|---|---|---|
| POST /v1/merchant/session | İşletme | İşletme anahtarını kısa bir oturuma dönüştür. |
| POST /v1/merchant/test-session | Herkes, yalnızca Testnet | Anahtarsız, yeni kimlikli işletme oturumu aç. Yalnızca kendi oluşturduğu siparişlere erişir. Sipariş yanıtı, ziyaretçinin fonlayacağı `channel` adresini içerir. |
| POST /v1/orders | İşletme | Siparişi ve katılım haklarını oluştur. |
| POST /v1/invites/redeem | Davetli | Tek kullanımlık kodu ilgili katılımcıya bağlı kısa bir oturuma dönüştür. |
| POST /v1/orders/{id}/participants | Katılımcı | Kendi Stellar adresini odaya bağla. Biçim ve tekillik denetlenir, sahiplik ancak imzayla kanıtlanır. |
| POST /v1/orders/{id}/attempts | İşletme | Kur teklifleri ve sabitlenmiş imza planlarını oluştur. |
| GET /v1/orders/{id} | Oda üyesi. Örnek sipariş herkese açık | Kapsamı daraltılmış güncel durum, varsa `refund` kaydı, ETag ve olay sürümü. |
| GET /v1/orders/{id}/readiness | Siparişin katılımcısı | Yalnızca kendi payları için, plan başına bakiyenin yetip yetmediği. Bilgi amaçlıdır, yayın öncesinde herkes yeniden denetlenir. |
| GET /v1/orders/{id}/plans/{variant} | Planda payı olan katılımcı | İmzalanacak işlem gövdesi, özeti ve kişisel tutarlar. |
| POST /v1/plans/{hash}/approvals | Katılımcı | Kendi imzasını yalnızca beklenen işlem gövdesine ekle. |
| POST /v1/orders/{id}/release | İşletme | Varyantı açıkça belirt ve uygunluğunu kontrol ederek yayın işini sıraya al. Yayın aynı istekte denenir. |
| POST /v1/orders/{id}/reconcile | İşletme | Sonucu belirsiz gönderimi beklenen hash ile yeniden oku. Ağa hiç çıkmadan yarıda kalan yayını en erken 90 saniye sonra tamamlar. Süren bir iade varsa onu okur ve `detail: refund` döner. |
| GET /v1/orders/{id}/events | Oda üyesi | SSE durum akışı. Yeniden bağlanmada Last-Event-ID kullan, sürüm boşluğunda güncel durumu yeniden oku. |
| GET /v1/orders/{id}/receipt | Yetkili taraf | Ağ, başarılı hash, defter numarası ve satıcıya ulaşan toplam. |
| POST /v1/orders/{id}/refunds | İşletme | Gövdesiz çağrı imzalanacak iade işlemini ve `networkPassphrase` değerini döner. `signedXdr` ile çağrı, ödemeler asıl ödeyenlerle birebir eşleşirse onu yayınlar. Yanıt kaybolduysa aynı çağrı sonucu yeniden okur. Sipariş başına tek iade. |
| GET /v1/demo | Herkes | Oturumsuz okunabilen örnek siparişin kimliği veya `null`. |
| GET /v1/health | Herkes | Ağ, imzalama durumu, kanal adresi ve depo türü. |

## Sipariş örneği

```json
{
  "bookingRef": "ROOM-K7",
  "destination": "G...",
  "targetAsset": {"network": "TESTNET", "code": "PPUSD", "issuer": "G..."},
  "targetTotalAmount": "300",
  "participants": [
    {"id": "ege", "displayName": "Ege"},
    {"id": "emir", "displayName": "Emir"}
  ],
  "plans": [
    {
      "variant": "A",
      "legs": [
        {
          "payerId": "ege",
          "sourceAsset": {"network": "TESTNET", "code": "PPUSD", "issuer": "G..."},
          "targetAmount": "150"
        },
        {
          "payerId": "emir",
          "sourceAsset": {"network": "TESTNET", "code": "XLM"},
          "sourceMaxAmount": "303",
          "targetAmount": "150"
        }
      ]
    }
  ],
  "primaryHoldSeconds": 600,
  "backupHoldSeconds": 600
}
```

Şemanın tamamı `src/contracts/order.ts` içindeki `createOrderSchema`. `G...` yerine tam Stellar adresi gelir. Alıcı adresini işletme istekte verir, ayrı bir işletme profili yoktur. `bookingRef` işletme başına tekildir ve kişisel bilgi içermemelidir. `sourceMaxAmount` yalnızca farklı varlıkla ödeyen payda verilir. Her planın toplamı `targetTotalAmount` ile tam eşleşmelidir. B’nin listelenmesi imza veya kabul anlamına gelmez.

## Tekrar davranışı

- `Idempotency-Key` sipariş oluşturma ve yayında okunur, isteğe bağlıdır. Aynı aktör ve anahtar farklı gövdeyle gelirse 409. Aynı gövdeyle tekrar, saklanmış yanıtı döndürmez. İkinci sipariş, rezervasyon kimliği kullanıldığı için 409 alır.
- `If-Match` deneme, imza ve yayın isteklerinde okunur, isteğe bağlıdır. Verilen sürüm güncel değilse 412.
- Bozuk JSON 400. Geçersiz gövde, yanlış imza, ihraççı veya tutarda 422. Rol uygun değilse 403. Çok sık istekte 429.
- Yayın isteği kabul edilirse 202. Makbuz yalnızca zincirdeki başarı, alıcı, varlık ve miktar doğrulamasından sonra üretilir.
- Katılımcı adına otomatik imza atılmaz. Özel anahtar alınmaz. İmzalı zarflar, davet kodları ve kimlik doğrulama sırları URL sorgusuna, analitiğe ve olay akışına girmez.
- Oturum çerezleri imzalı, HttpOnly ve SameSite=Strict olur. Secure yalnızca `PUBLIC` ağda eklenir. Tarayıcı davet kodunu bağlantı parçasından okuyup POST ile değiştirir, sonra adresi temizler.
- Aynı tarayıcı birden çok rol oynayacaksa `X-Pactpay-Seat` başlığı hangi HttpOnly çerezin kullanılacağını seçer. Olay akışı başlık gönderemediği için aynı değeri `seat` sorgusunda taşır. Bu değer yetki vermez, rol imzalı çerezden okunur.
