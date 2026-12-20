# PactPay | Geliştirici için marka kılavuzu

Sürüm 3.0 • Kırmızı, siyah ve gri • 20 Aralık 2026

Bu dosya proje klasöründe logo entegrasyonu yapacak geliştiriciler içindir. Ürün davranışını ve imza kurallarını [teknik raporda](PactPay-Rapor.pdf), ekran örneklerini [marka kılavuzunda](PactPay-Marka-Kilavuzu.pdf), sunum akışını ise [kısa özette](PactPay-Playbook.pdf) bulabilirsiniz.

## İlk beş dakika

1. Editörde paketi çıkardığınız kök klasörü açın. Terminalin bulunduğu dizinde `package.json` ve `package-lock.json` yer almalı.
2. Node.js 24 ile `npm ci --ignore-scripts --no-fund --no-audit` çalıştırın.
3. `npm run check` ile TypeScript denetimini, karar testlerini, PGlite kısıt denemelerini ve Vite üretim derlemesini çalıştırın.
4. `npm run dev` ile yerel önizlemeyi açın. Terminalde yazan adrese gidin. İki biçim ve üç görünümden uygun olanı seçip dosyayı indirin.
5. Derleme sonrası dağıtım görünümünü `npm run preview` ile çalıştırabilirsiniz. Doğrudan dosyaya çift tıklamak yerine yerel sunucuyu kullanın.

**Ödeme kapsamı** Bu sayfa yalnızca logo seçer ve indirir. Sunumda ödeme uygulaması olarak tanıtmayın. Cüzdan, XDR, ağ gönderimi, anahtar ve müşteri verisi kullanmaz. Finansal karar örneği ve SQL taslağı ayrı klasörlerdedir.

## Resmî çizimler ve kaynak dosyalar

Tasarımda büyük P harfi penguenin gövdesiyle aynı biçimdedir. Sağdaki sivri gaga gri, sol kanat kırmızıdır. Marka adı bitişik yazılır. Harfler çizgilerden oluşur. SVG’nin içinde font, script, harici istek veya gömülü fotoğraf bulunmaz.

| Nerede | SVG | PNG |
| --- | --- | --- |
| Açık zemin | [Yatay](../public/brand/pactpay-logo.svg) | [1840 × 480](../public/brand/pactpay-logo.png) |
| Koyu zemin | [Yatay](../public/brand/pactpay-logo-dark.svg) | [1840 × 480](../public/brand/pactpay-logo-dark.png) |
| Tek renk belge | [Siyah](../public/brand/pactpay-logo-mono.svg) | [1840 × 480](../public/brand/pactpay-logo-mono.png) |
| Açık zemin simgesi | [Penguen](../public/brand/pactpay-mark.svg) | [1024 × 1024](../public/brand/pactpay-mark.png) |
| Koyu zemin simgesi | [Penguen](../public/brand/pactpay-mark-dark.svg) | [1024 × 1024](../public/brand/pactpay-mark-dark.png) |
| Tek renk simge | [Siyah](../public/brand/pactpay-mark-mono.svg) | [1024 × 1024](../public/brand/pactpay-mark-mono.png) |
| X profil görseli | [Kare kaynak](../brand-social/pactpay-profile.svg) | [1024 × 1024](../brand-social/pactpay-profile.png) |
| X kapak görseli | [Yatay kaynak](../brand-social/pactpay-header.svg) | [1500 × 500](../brand-social/pactpay-header.png) |

Ana çizimleri web sayfasında SVG olarak kullanın. PNG sürümlerinde dış zemin şeffaftır. Sosyal medya dosyalarında ve sekme simgelerinde sabit zemin vardır. Profil fotoğrafını X’e yüklerken kareyi tekrar kırpmadan daire önizlemesini kontrol edin.

## Bir projeye taşıma

- Sadece görseller için `public/brand/` klasörünü hedef projenin statik dizinine kopyalayın.
- React kullanıyorsanız [PactPayLogo.tsx](../src/brand/PactPayLogo.tsx) dosyasını da alın. React dışında bileşen bağımlılığı yoktur. CSS, önizleme sayfası ve SQL kodu zorunlu değildir.
- Stil sistemini taşımak için [pactpay.css](../design/pactpay.css) dosyasını da alın. Değişkenler `:root` altında tanımlanır. Bileşen kuralları `.pp` içinde etkindir. Genel sınıf isimlerini çakışmaya karşı kontrol edin.
- V1 kullanan projelerde `--pp-blue` yerine `--pp-red`, `--pp-blue-hover` yerine `--pp-red-hover` kullanın. Eski mint vurgunun yerini sakin gri yüzeyler alır. Yeni renk sistemini kopyalarken eski dosyayı iki kez import etmeyin.

### React

Aşağıdaki örnek `src/App.tsx` içindir. Üst menü siyah olduğu için yüzey olarak `dark` gönderilir.

```tsx
import { PactPayLogo } from './brand/PactPayLogo'
import '../design/pactpay.css'

export default function App() {
  return (
    <div className="pp">
      <header style={{ background: 'var(--pp-ink)', padding: 16 }}>
        <a href="/" aria-label="PactPay ana sayfası">
          <PactPayLogo surface="dark" width={161} decorative />
        </a>
      </header>
      <section className="card">
        <PactPayLogo variant="mark" width={40} />
        <p>2/3 imza alındı. Tahsil edilen tutar 0 USDC.</p>
      </section>
    </div>
  )
}
```

| Özellik | Varsayılan | Anlamı |
| --- | --- | --- |
| `variant` | `logo` | `mark` yalnızca pengueni gösterir. |
| `surface` | `light` | `dark` koyu zemin içindir. `mono` açık zemine siyah çizim koyar. |
| `width` | `161` veya `40` | CSS pikseli. Yükseklik orana göre kendiliğinden hesaplanır. |
| `basePath` | `/brand` | Alt dizinde örneğin `/demo/brand`. Sonda eğik çizgi olabilir. |
| `decorative` | `false` | Bağlantının kendi etiketi varsa açın. Aksi durumda görselin adı PactPay olarak okunur. |
| `className` ve `style` | yok | Yerleşim için kullanılabilir. Boy oranını değiştirmeyin. |

Vite alt dizinde yayınlanıyorsa `basePath={import.meta.env.BASE_URL + 'brand'}` kullanabilirsiniz. Vite taban adresini yayınlandığı konuma göre ayarlayın. Birden fazla derin bağlantı varsa mutlak taban yolu tercih edin.

### HTML

```html
<!-- head -->
<link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32.png">
<link rel="icon" type="image/svg+xml" href="/brand/favicon.svg">
<link rel="apple-touch-icon" sizes="180x180" href="/brand/apple-touch-icon.png">
<meta name="theme-color" content="#101012">
<!-- body -->
<img src="/brand/pactpay-logo.svg" alt="PactPay" width="161" height="42">
```

Kare mobil simgeler için `icon-192.png` ve `icon-512.png` mevcuttur. Uygulama manifestini kendi projenizin adı, kapsamı ve başlangıç URL’siyle tanımlayın. Tek başına simge dosyası çevrimdışı yükleme sağlamaz.

## Görsel kararlar ve finansal durumlar

| Rol | Renk | Kullanım |
| --- | --- | --- |
| Kanat ve birincil düğme | `#E62030` | Beyaz düğme metni. Üzerinde yarı şeffaflık uygulamayın. |
| Yazı ve doğrulanmış ödeme | `#101012` | Açık zeminde başlık, başarı rozetinde beyaz yazı için arka plan. |
| Gaga grisi | `#92959E` | Dekoratif yüzey. Beyaz zeminde küçük açıklamalarda kullanmayın. |
| İkincil metin | `#55555D` | Açıklama ve bekleyen durumlar. |
| Hata | `#A11222` ve `#FDEBED` | Koyu kırmızı metin, açık renk kart ve açık hata nedeni. |

Yatay logonun çevresinde yüksekliğinin en az dörtte biri kadar boşluk bırakın. 115 CSS pikselden daha dar alanlarda simgeye geçin. Üst menü için 161 × 42, mobilde 138 × 36 önerilir. Tıklanan küçük simgeyi daha büyük bir bağlantı alanına yerleştirin. Karanlık modda rengi bir CSS filtresiyle ters çevirmeyin. Arayüz metni için önerilen Manrope ve Inter yerel olarak yüklenmediyse sistem fontu devreye girer.

```html
<div class="pp">
  <span class="status" data-kind="signed">İmzalandı · Tahsilat bekleniyor</span>
  <span class="status" data-kind="waiting">Ağ kontrol ediliyor</span>
  <span class="status" data-kind="paid">Ödendi · 300 USDC</span>
  <span class="status" data-kind="failed">İşlem durdu · Kur sınırı aşıldı</span>
</div>
```

Bu dört satır ayrı durum örnekleridir. Aynı siparişte yalnızca geçerli durumu gösterin. İmza sayısı tek başına tahsilat kanıtı değildir. Ağ sonucu bilinmiyorsa ikinci ödeme istemeyin. Ödeme makbuzunda ilgili ağ, alıcı, varlık, doğrulanmış tutar ve işlem kimliği yer almalı.

## Sosyal medya

Önerilen profil adı **PactPay**. Penguen simgesi SVG ve PNG olarak sağlanır. Kodda, belgelerde ve uygulamada emoji kullanmayın.

Örnek Türkçe paylaşım

> Üç kişi bir evi ayırtıyor. 300 USDC’yi neden biri tek başına ödesin? Herkesin kendi payını imzalayabileceği PactPay’i Stellar üzerinde geliştiriyoruz.

Örnek İngilizce paylaşım

> One booking. Three wallets. Nobody fronts the full amount. We’re building PactPay on Stellar so everyone can sign their own share.

## Teslim kontrolü

- 320, 390 ve 1280 px genişlikte önizleme, 16–64 px simge ve klavye odağını kontrol edin.
- Farklı zeminlerde göz ve gaga ayrıntısı korunmalı. SVG ek dosya ve font istememeli.
- SVG ve PNG adları seçili logoya uymalı. Üretim adresinin HTML yerine gerçek görsel döndürdüğünü kontrol edin.
- Kullanıcıya gidecek belgelerde eski renkleri, ödeme kanıtı gibi görünen taslakları ve örnek ağ verilerini kontrol edin.
- Telefon, ekran okuyucu ve X’in gerçek kırpma ekranını yayımdan önce ayrıca deneyin.

Bu görsel çalışması marka tescili veya isim uygunluğu araştırması içermez. Önceki teknoloji raporunda paylaşılan isim çakışması değerlendirmesini lansman öncesinde ele alın.

