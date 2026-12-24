# Önerilen HTTP sözleşmesi

Bu dokümandaki uçların tamamı `src/bootstrap/routes/` altında uygulandı. Aşağıdaki alanlar örnek değerlerdir. Her mutasyon için yetki, kapsam doğrulaması, Idempotency-Key ve var olan kaynaklarda If-Match sürümü aranır. İlk oluşturma sürüm gerektirmez. İşletmenin kimliği oturumdan türetilir.

## Önerilen uçlar

| Yöntem ve yol | Kim | İşlev |
|---|---|---|
| POST /v1/merchant/session | İşletme | İşletme anahtarını kısa bir oturuma dönüştür. |
| POST /v1/merchant/test-session | Herkes, yalnızca Testnet | Anahtarsız, yeni kimlikli işletme oturumu aç. Yalnızca kendi oluşturduğu siparişlere erişir. Sipariş yanıtı, ziyaretçinin fonlayacağı `channel` adresini içerir. |
| POST /v1/orders | İşletme | Siparişi ve katılım haklarını oluştur. |
| POST /v1/invites/redeem | Davetli | Tek kullanımlık kodu ilgili katılımcıya bağlı kısa bir oturuma dönüştür. |
| POST /v1/orders/{id}/participants | Katılımcı | Kendi adresini doğrula ve kaynak varlığını seç. |
| POST /v1/orders/{id}/attempts | İşletme | Kur teklifleri ve sabitlenmiş imza planlarını oluştur. |
| GET /v1/orders/{id} | Yetkili oda üyesi | Kapsamı daraltılmış güncel durum, ETag ve olay sürümü. |
| POST /v1/plans/{hash}/approvals | Davetli | Kendi imzasını yalnızca beklenen işlem gövdesine ekle. |
| POST /v1/orders/{id}/release | İşletme | Varyantı açıkça belirt ve uygunluğunu kontrol ederek yayın işini sıraya al. |
| GET /v1/orders/{id}/events | Oda üyesi | SSE durum akışı. Yeniden bağlanmada Last-Event-ID kullan, sürüm boşluğunda güncel durumu yeniden oku. |
| GET /v1/orders/{id}/receipt | Yetkili taraf | Ağ, başarılı hash, defter numarası ve satıcıya ulaşan toplam. |
| POST /v1/orders/{id}/refunds | İşletme | Gövdesiz çağrı imzalanacak iade işlemini döner. `signedXdr` ile çağrı onu yayınlar. Sipariş başına tek iade. |

## Sipariş örneği

```json
{
  "bookingRef": "ROOM-K7",
  "amount": "300.0000000",
  "assetRef": "TESTNET_USDC",
  "plans": [
    {"variant": "A", "shares": {"a": "100", "b": "100", "c": "100"}},
    {"variant": "B", "shares": {"a": "150", "b": "150"}}
  ]
}
```

`assetRef` sunucuda izinli ağ, kod ve ihraççı üçlüsüne çözülür. İşletme adresi doğrulanmış profilden alınır. İşlem kimliği dış sistemde tekil ve kişisel bilgi içermeyen bir değer olmalı. Her varyantın toplamını en küçük ortak hedef biriminde hesaplayın. B’nin listelenmesi imza veya kabul anlamına gelmez.

## Önerilen tekrar davranışı

- Aynı aktör, uç ve anahtar ile aynı istek yinelenirse önceki kaynak referansı döner. Gövde değişmişse 409.
- Kaynak sürümü uyuşmazsa 412. Yanlış imza, ihraççı veya tutarda 422. Rol uygun değilse 403. Çok sık istekte 429.
- Ödeme gönderimi kuyruğa alınırsa 202. Makbuz yalnızca zincirdeki başarı, alıcı, varlık ve miktar doğrulamasından sonra üretilir.
- Katılımcı adına otomatik imza atılmaz. Özel anahtar alınmaz. İmzalı zarflar, davet kodları ve kimlik doğrulama sırları URL sorgusuna, analitiğe ve olay akışına girmez.
- Çerezli oturumlarda aynı kaynak, HttpOnly, Secure ve SameSite kısıtlamaları, CSRF önlemleri ve kullanıcı bazlı yetkilendirme gerekir. Davet kodunu bağlantı parçasından okuyup POST ile değiştirin, sonra tarayıcı geçmişindeki adresi temizleyin.
- Aynı tarayıcı birden çok rol oynayacaksa `X-Pactpay-Seat` başlığı hangi HttpOnly çerezin kullanılacağını seçer. Başlık yetki vermez, rol imzalı çerezden okunur.
