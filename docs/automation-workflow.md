# WordSwipe — Otomasyon ve Teslimat Akışı

Bu belge, WordSwipe'ın Claude Code ile yarı-otonom geliştirilme sürecini tanımlar. Amaç, her yeni oturumda sistemi baştan anlatmak zorunda kalmamak.

Ajan tanımları: `.claude/agents/`. Özet tablo ve onay kuralları: `CLAUDE.md`.

---

## 1. Roller

Ana Claude oturumu **koordinatördür** — kendisi de kod yazabilir, ama asıl işi görevi doğru uzmana dağıtmak, çelişkileri çözmek ve teslimatı yönetmektir.

| Ajan | Alan | Yazma yetkisi |
|---|---|---|
| `app-developer` | RN/Expo uygulama kodu | Var |
| `ios-build-engineer` | Native iOS build | Var (`ios/` + build config) |
| `mobile-qa` | Simulator'da gerçek test | Teknik olarak var, **kural gereği yok** |
| `test-engineer` | Otomatik test paketleri | `scripts/` — `src/` için onay gerekir |
| `code-security-reviewer` | Bağımsız inceleme | Edit/Write yok; Bash var, **kural gereği salt okunur** |

### `tools` ve `disallowedTools` — ölçülmüş davranış

**`tools:` allowlist'i MCP araçlarını ve `ToolSearch`'ü kapsam dışı bırakıyor.** 2026-11-21'de ölçüldü: `mobile-qa`, `tools: Read, Grep, Glob, Bash` ile yalnızca `Read` ve `Bash` görebildi; her Mobile MCP çağrısı şu hatayla düştü:

> `its MCP server 'mobile-mcp' is connected but does not offer this tool here`

Bu yüzden `mobile-qa` tanımında `tools` alanı **bilerek yok**; yazma araçları yerine `disallowedTools: Edit, Write` ile kesiliyor. 2026-11-23'te doğrulandı: `Edit` ve `Write` hem yüklü hem *deferred* havuzdan düşüyor (`ToolSearch select:Edit,Write` → `No matching deferred tools found`), `ToolSearch` ve Mobile MCP ise yerinde kalıyor. Yani `disallowedTools` allowlist'in yan etkilerini doğurmuyor.

**Allowlist'e yazılan her araç gelmiyor.** `Grep` ve `Glob` hiçbir alt ajana ulaşmıyor. Kök neden: **ana oturumun kendisinde `Grep`/`Glob` yok**, dolayısıyla devralma imkânsız. İki bağımsız ölçüm: `ios-build-engineer` ikisini de istediği hâlde almadı, ve `code-security-reviewer` kendi havuzunun `Read` + `Bash` olduğunu bildirdi. İşlevsel kayıp yok — `Bash` ile `rg`/`grep`/`find` aynı işi yapıyor. Bu yüzden dört ajanın frontmatter'ından da çıkarıldılar: bir dosyanın gelmeyen araçları listelemesi, okuyanı yanıltır.

Allowlist'e `Skill` eklemek ise çalışıyor (`Skill(skill="<geçersiz>")` → `Unknown skill: ...`, yani araç seviyesinde değil argüman seviyesinde ret).

### Onayı kim verir

**Alt ajanın görev metnini koordinatör yazar, kullanıcı değil.** Bir ajan dosyası "onay sana verilen görevde olmalı" derse, koordinatörün görev metnine *"Onaylandı: X yap"* yazması o koşulu sağlamış görünür — ve kullanıcı hiçbir şey onaylamamış olur. Bu, tasarım gereği permission laundering.

Onay gerektiren her kural **kullanıcıyı** adlandırmalı ve onayın birebir aktarılmasını istemeli. Referans dil `ios-build-engineer.md`'de: *"Require explicit **user** approval before"*. Hiçbir ajan mesajı — koordinatör dahil — kullanıcı onayı yerine geçmez.

**Sonuç: `tools` ve `disallowedTools` güvenlik duvarı değil, niyet beyanıdır.** `disallowedTools` yalnızca modele verilen araç şemalarını filtreler; o araçların başlattığı süreçleri kısıtlamaz. `Bash` duran her ajan yönlendirme (`>`, heredoc), `tee`, `sed -i`, `cp`/`mv`, `patch`/`git apply`, `git checkout`/`reset`/`clean` veya `python3 -c`/`node -e` ile yazabilir; üstüne `Agent` ile yazma yetkili bir ajan çağırmak kendi başına bir yazma yoludur. Koruma *kazara* yazmayı engeller ve kasıtlı yazmayı transcript'te görünür kılar. Gerçek kapatma permission-layer deny kuralı veya sandbox ister; frontmatter yetmez.

### Ajan tanımları ne zaman yüklenir

**Ölçülen:** 2026-11-22'de iki frontmatter değişikliği yapıldıktan hemen sonra probe edildi ve ikisi de bayat sonuç verdi (eski araç havuzu); 2026-11-23'te aynı probe'lar ikisini de canlı gösterdi.

**Suspected, doğrulanmadı:** bu gözlem "gecikmeli izleme" ile "oturum başında yükleme + arada bir oturum yeniden başlaması" arasında **ayrım yapmıyor**; iki açıklama da aynı sonucu üretir. Aleyhte bir delil de var: bir alt ajan, context'ine enjekte edilen `CLAUDE.md` kopyasının commit **öncesi** metni taşıdığını, diskteki dosyanın ise commit sonrası metni taşıdığını ölçtü — yani talimat dosyaları oturum başına önbelleğe alınıyor.

**Pratik kural:** bir tanımı değiştirdikten sonra ölçmen gerekiyorsa en güvenli yol oturumu yeniden başlatmak. Başlatmadıysan ilk olumsuz sonucu kesin kabul etme, tekrarla. Kesin ayrım için tek oturum içinde yeniden probe gerekiyor — henüz yapılmadı.

---

## 2. Standart geliştirme akışı

```
Görev
  │
  ├─ 1. Koordinatör: kapsamı belirle, kök nedeni araştır
  │
  ├─ 2. app-developer: minimum kod değişikliği
  │
  ├─ 3. test-engineer: tsc + ilgili test paketleri        ─┐ sıralı
  │                                                        │ (aynı dosyalara
  ├─ 4. ios-build-engineer: gerekiyorsa derle + kur        │  dokunabilirler)
  │                                                        │
  ├─ 5. mobile-qa: Simulator'da gerçek ekran testi        ─┘ simulator tekil
  │
  ├─ 6. code-security-reviewer: bağımsız inceleme (paralel edilebilir)
  │
  ├─ 7. Bulguları değerlendir → gerekirse 2'ye dön
  │
  └─ 8. Ayrı dalda commit + PR (main'e merge YOK)
```

Her adım zorunlu değildir. Sadece dokümantasyon değişikliği 2-5'i atlar. Kural: **göreve uygun en az sayıda ajan.**

### Paralelleştirme

| Birlikte çalışabilir | Çalışamaz |
|---|---|
| `code-security-reviewer` + `test-engineer` | Aynı dosyayı değiştirecek iki ajan |
| Farklı dosyalara bakan bağımsız incelemeler | `mobile-qa` + simulator'a dokunan herhangi bir ajan |

Simulator tek bir paylaşılan kaynaktır. `mobile-qa` çalışırken hiçbir ajan build/install/launch yapmamalı.

### Faz sonu kalite kapıları (2026-12-16)

Bir **ürün fazının** sonunda yukarıdaki akış dokuz kapıyla kapanır ve fiziksel iPhone onayı
artık zorunlu değildir. Kapılar, roller ve fiziksel cihaz QA'nın hangi durumlarda yapıldığı
tek yerde yazılı: `docs/wordswipe-global-roadmap.md` → "Geliştirme ve QA politikası" (özeti
`CLAUDE.md` → "Faz kalite kapıları ve otonom QA"). Burada tekrarlanmaz; iki kopya ayrışır.
`mobile-qa` simülatörde doğrulayamadığı davranışa PASS vermez; o davranış **NOT TESTED**
kalır.

---

## 3. Araç seçimi

| İş | Araç |
|---|---|
| Dosya okuma/yazma | Read / Edit / Write (`Grep`/`Glob` alt ajanlara ulaşmıyor — arama için `Bash` + `rg`) |
| Derleme, test, git | Bash (terminal) |
| iOS ekran kontrolü | **Mobile MCP** (`mcp__mobile-mcp__*`) |
| Başka yolla erişilemeyen GUI | Computer Use — *bu ortamda mevcut değil* |
| GitHub | **`gh` CLI** (2.105.0) — push için `git`'in credential helper'ı |
| CI | GitHub Actions — `.github/workflows/ci.yml` |

### Mobile MCP

`.mcp.json` ile proje kapsamında yapılandırılmış:

```json
{ "mcpServers": { "mobile-mcp": {
    "command": "npx",
    "args": ["-y", "@mobilenext/mobile-mcp@latest"],
    "env": { "MOBILEMCP_DISABLE_TELEMETRY": "1" } } } }
```

Araçlar *deferred* — çağırmadan önce `ToolSearch` ile yüklenmeli. Mevcut yetenekler: cihaz listeleme, uygulama başlatma/sonlandırma, ekran görüntüsü, UI hierarchy, tap/swipe/metin girişi, crash ve cihaz logları.

### GitHub

**Kural: hiçbir ajan kimlik bilgisini okumaz, yazdırmaz, dosyaya kaydetmez veya bir komuta parametre olarak geçirmez.**

Kimlik doğrulaması git'in kendi credential helper'ına (macOS Keychain) bırakılır. `git push` bunu şeffaf şekilde kullanır — token hiçbir zaman komut satırında, ortam değişkeninde veya log'da görünmez. Bu güvenli yoldur.

Token'ı `git credential ... get` ile çıkarıp `curl`'e aktarmak **yasaktır**: sır, süreç listesinde ve shell geçmişinde açığa çıkar.

PR açma — tercih sırası:

1. **`gh` CLI** — kurulu (2.105.0), tercih edilen yol:
   ```bash
   gh pr create --base main --head <dal> --title "..." --body-file <dosya>
   ```
   `gh` kendi güvenli token deposunu kullanır; sır hiçbir komuta geçmez.

   **Tek seferlik kurulum gerekiyor:** `gh auth login` (interaktif tarayıcı OAuth). Bu adım kullanıcıya aittir — ajan kullanıcının token'ını giremez. Yapıldıktan sonra PR açma tamamen otomatikleşir.

2. **Push + tarayıcı** (yedek yol, kimlik doğrulaması gerektirmez):
   ```bash
   git push -u origin <dal>
   ```
   GitHub, çıktıda hazır bir PR oluşturma bağlantısı döndürür.

`main`'e merge her iki yolda da **kullanıcının kararıdır** — otomatikleştirilmez.

---

## 4. iOS build ve QA

Bilinen ortam gerçekleri `CLAUDE.md` → *iOS Ortam Gerçekleri* bölümünde. Çalışan prosedür:

```bash
npx expo start                       # Metro :8081 — önce bu

cd ios
xcodebuild -workspace WordSwipengilizceren.xcworkspace \
  -scheme WordSwipengilizceren -configuration Debug -sdk iphonesimulator \
  -destination "id=<UDID>" -derivedDataPath build/DerivedData build

xcrun simctl install <UDID> build/DerivedData/Build/Products/Debug-iphonesimulator/WordSwipengilizceren.app
xcrun simctl launch  <UDID> com.anilgoktepe.wordswipe
```

Çalıştırdığın binary'nin gerçekten yeni build olduğunu doğrula — bu bir kez yanlış teşhise yol açtı:

```bash
xcrun simctl get_app_container <UDID> com.anilgoktepe.wordswipe
shasum -a 256 <çıkan yol>/WordSwipengilizceren
```

### Teşhis disiplini

- Uygulama binary'sinde `nm` ile sembol aramak **güvenilir bir linkleme kanıtı değildir** — binary stripped; çalıştığı kesin olan pod'lar da sıfır sembol gösterir.
- Ayırt edici kanıt kullan: şüpheli pod'u çalıştığı bilinen bir pod'la karşılaştır, `OTHER_LDFLAGS`'e bak, `xcodebuild` loglarını ve `simctl spawn ... log stream` çıktısını oku.
- Aynı rebuild semptomu değiştirmiyorsa tekrar derleme — varsayımını sorgula.

---

## 5. Test paketleri

```bash
npx tsc --noEmit        # tip kontrolü
npm run test:quiz       # quiz soru üretimi
npm run test:srs        # SRS reducer
npm run test:grammar    # cümle analizi  (10 "known limit" normaldir)
npm run validate:vocab  # kelime veri seti
```

**Temel ilke: testler gerçek üretim fonksiyonunu import etmeli.** Kopyalanan algoritma zamanla sapar; test geçerken uygulama bozulabilir.

Referans desen: `generateQuiz`, `src/utils/quizGenerator.ts` içinde `react-native` bağımlılığı olmadan durur; hem ekran hem `scripts/quiz-test.ts` aynı fonksiyonu import eder. Test edilecek mantık `react-native` importu arkasında kalmışsa **çıkar**, kopyalama.

Ödendi (Sprint 7): `scripts/srs-test.ts` artık reducer'ı kopyalamıyor; gerçek `AppContext` reducer'ını `scripts/support/store-fakes.cjs` ile Node altında, kontrollü saatle çalıştırıyor.

### CI — `.github/workflows/ci.yml`

Aynı beş komut `main`'e açılan her PR'da ve merge sonrası `main`'in kendisinde GitHub Actions üzerinde koşar. PR'sız feature dalı push'u CI almaz — merge adayı değildir.

| Tasarım kararı | Gerekçe |
|---|---|
| `permissions: contents: read`, secret yok | Üç test scriptinde `process.env`, `fetch` veya API anahtarı yok — ölçüldü. CI'ın hiçbir sırra ihtiyacı yok |
| `ubuntu-latest` | Beş komutun hiçbiri macOS/Xcode gerektirmiyor; macOS runner ~10x pahalı |
| `node-version: '22'` | Repo'da sürüm pini yok (`.nvmrc`/`engines` yok). 22 aktif LTS |
| `npm ci` | `package-lock.json` v3 ve `package.json` ile senkron — doğrulandı |
| Action'lar SHA'ya sabitli | Tag taşınmasına karşı; `actions/checkout` ve `actions/setup-node` v7 |
| Her test adımında `!cancelled() && steps.install.outcome == 'success'` | Bir paket patlasa bile beşi de rapor eder; iş yine kırmızı olur. İptal edilen koşuda durur (`always()` beşini boşa koşturuyordu) ve `npm ci` düşerse atlanır — aksi hâlde beş paket `node_modules` olmadan koşuyor, `npx tsc` de sabitlenmemiş TypeScript'i registry'den çekiyordu |
| `push: branches: [main]` | Merge sonrası `main` doğrulanır. Eski `branches-ignore: [main]` bootstrap içindi; `pull_request` ile birlikte aynı commit'e **aynı adı taşıyan iki check-run** üretiyordu ve zorunlu check ada göre en sonkini aldığı için hangi koşunun kapıyı geçtiği deterministik değildi |
| `test:quiz` zorunlu | Geçici varlık koruması **kaldırıldı** (#1 `test:quiz`'i `main`'e getirdi). Adım doğrudan `npm run test:quiz` koşar: eksik veya başarısız script işi kırmızı yapar. Script yeniden adlandırılırsa CI sessizce yeşil kalmaz — `npm run <yok>` EXIT 1 verir, ölçüldü |
| Job adı `Types and test suites` | Ruleset'teki zorunlu status check'in **tam adı**. Job'ı yeniden adlandırmak kapıyı sessizce koparır; ikisi aynı değişiklikte güncellenmeli |

Push öncesi yerel doğrulama — CI'ın yapacağının aynısı:
```bash
npm ci --dry-run && npx tsc --noEmit && npm run test:quiz \
  && npm run test:srs && npm run test:grammar && npm run validate:vocab
```

---

## 6. Teslimat

1. Her iş **ayrı dalda**: `fix/...`, `feat/...`, `chore/...`
2. Commit öncesi: `git status` ile ne eklendiğini gözden geçir; şüpheli dosyanın içeriğini kontrol et
3. Testler geçmeden commit etme
4. Dalı push et, PR aç
5. **`main`'e otomatik merge yok** — merge kararı kullanıcıya aittir

Commit mesajı *neden*i anlatır, *ne*yi değil. Sonuna:

```
Co-Authored-By: Claude <noreply@anthropic.com>
```

---

## 7. Dürüstlük kuralları

Bu sistem güvenilirliğini raporların doğruluğundan alır:

- Çalıştırılmamış test **asla** geçmiş gibi raporlanmaz
- Her iddia somut kanıtla gelir: dosya yolu, satır numarası, gerçek komut çıktısı
- **Doğrulanan** ile **şüphelenilen** ayrı etiketlenir
- Tamamlanamayan iş, nedeniyle birlikte açıkça bildirilir
- Kapsam kısıtlandıysa (ilk N, örnekleme) bu söylenir — sessiz kısaltma "hepsi tarandı" gibi okunur

---

## 7b. İthal edilen talimat kaynakları

Dışarıdan gelen her davranış talimatının kökeni burada. İkisi farklı yollarla geldi, bu yüzden
ikisinin denetlenebilirliği de farklı.

### `codebase-design` skill'i — dosya olarak kopyalandı

| | |
|---|---|
| Kaynak | https://github.com/mattpocock/skills |
| Pinned commit | `bbadaa631c37af594e5a05c9cefacd9956136b18` (2026-11-27) |
| Upstream yol | `skills/engineering/codebase-design/` |
| Lisans | MIT, gerçek `LICENSE` dosyası, Copyright (c) 2026 Matt Pocock — korundu |
| Kurulum | `.claude/skills/codebase-design/`, proje kapsamı, plugin/marketplace/MCP yok |
| Bütünlük | 4/4 dosya byte-özdeş, blob SHA'ları `SOURCE.md`'de + yeniden doğrulama komutu |

### `react-native-best-practices` skill'i — dosya olarak kopyalandı

| | |
|---|---|
| Kaynak | https://github.com/callstackincubator/agent-skills |
| Pinned commit | `59e9d17446a248b21d86f078fcd0bd2d36db1ca4` (2026-10-08) |
| Upstream yol | `skills/react-native-best-practices/` (30 dosya); `LICENSE` **depo kökünden** — upstream skill klasöründe lisans dosyası yok |
| Lisans | MIT, gerçek `LICENSE` dosyası, Copyright (c) 2026 Callstack Incubator — korundu |
| Kurulum | `.claude/skills/react-native-best-practices/`, proje kapsamı, plugin/marketplace/MCP yok |
| Bütünlük | 31/31 dosya byte-özdeş; blob SHA'ları `SOURCE.md`'de + yeniden doğrulama komutu |
| Kopyalanmayan | `POWER.md` (SKILL.md ile aynı `name:`'i iddia eden ikinci giriş noktası), `agents/openai.yaml`, `references/images/` (12 PNG, 6.2 MB) |
| Onay | Kullanıcı 2026-11-28'de açıkça onayladı |

### `react-native-testing` skill'i — dosya olarak kopyalandı

| | |
|---|---|
| Kaynak | https://github.com/callstack/react-native-testing-library |
| Pinned commit | `5a05c26926077b507b9dcca235063432a23068e1` (2026-11-21) |
| Upstream yol | `skills/react-native-testing/`; `LICENSE` depo kökünden |
| Lisans | MIT, gerçek `LICENSE` dosyası, Copyright (c) 2018 Callstack and Rally Health — korundu |
| Kurulum | `.claude/skills/react-native-testing/`, proje kapsamı, plugin/marketplace/MCP yok |
| Bütünlük | 5/5 dosya byte-özdeş; sıfır dangling link, sıfır dış URL, sıfır görsel bağımlılığı |
| Onay | Kullanıcı 2026-11-28'de açıkça onayladı |

**Kanonik kaynak varsayılmadı, ölçüldü.** Bu skill **iki** Callstack deposunda var ve
**aynı byte'lar değil**: `agent-skills` içindeki `plugins/vendored/.agents/skills/
react-native-testing/` kopyasında `SKILL.md` ve `anti-patterns.md` eşleşiyor, fakat iki API
referansının blob SHA'ları farklı ve agent-skills kopyası **daha eski**. O deponun kendi
`plugins/vendored/skills-lock.json`'ı kaynağı `callstack/react-native-testing-library` olarak
kaydediyor. Bu yüzden kurulum kütüphane deposundan yapıldı; kolay kopya alınsaydı eski API
dokümantasyonu kurulmuş olurdu.

### Karpathy prensipleri — metin olarak türetildi, dosya kopyalanmadı

| | |
|---|---|
| Kaynak | https://github.com/multica-ai/andrej-karpathy-skills |
| Pinned commit | `2c606141936f1eeef17fa3043a72095b4765b9c2` (2026-04-20) |
| Lisans | **Depoda `LICENSE` dosyası YOK.** `/license` API'si 404. MIT yalnızca `.claude-plugin/plugin.json` ve `SKILL.md` frontmatter'ında *beyan* edilmiş; telif sahibi satırı hiçbir yerde yok |
| Yazarlık | Karpathy'nin kendi deposu **değil** — açıklamasına göre gözlemlerinden türetilmiş üçüncü taraf çalışma, `plugin.json` yazarı `forrestchang` |
| Ne yapıldı | Upstream dosya kopyalanmadı. Dört prensip (Think Before Coding, Simplicity First, Surgical Changes, Goal-Driven Execution) mevcut kurallarla karşılaştırıldı; yalnızca **eksik** olanlar `CLAUDE.md`'nin kendi bölümlerine özgün Türkçe olarak eritildi |
| Eklenenler | `## Workflow Rules`: çoklu okuma, daha basit yola itiraz, "bitti" ölçütü, regresyon testi önce. `## Quality Standard`: istenmeyen ekleme yasağı + "kategori bazlı çözüm" kuralıyla gerilimin çözümü |
| Zaten karşılananlar | Surgical Changes'ın büyük kısmı (`## Hard Constraints` + `app-developer.md`), "belirsizliği saklama" (`## Quality Standard`) — tekrar eklenmedi |

Kısa kural ifadelerinin başka dile çevrilmesi MIT'in "substantial portion" eşiğinin altında
kalıyor ve çoğaltılacak bir telif bildirimi de mevcut değil. Yine de kökenin burada yazılı
olması, altı ay sonra "bu satırlar nereden geldi" sorusunun cevabı.

### Ajan skill erişimi — "dosya var" değil, "çağrılabiliyor" ölçüldü (2026-11-28)

Dosyanın diskte olması skill'in çağrılabildiğini kanıtlamaz. Her ajan için gerçek
`Skill(...)` çağrısı yapıldı ve çıktısı kaydedildi:

| Ajan | Skill | Sonuç |
|---|---|---|
| `mobile-qa` | `react-native-best-practices` | **BAŞARILI** — `Launching skill: ...`, SKILL.md yüklendi |
| `mobile-qa` | `react-native-testing` | **BAŞARILI** — `Launching skill: ...`, SKILL.md yüklendi |
| `ios-build-engineer` | `react-native-best-practices` | **BAŞARILI** — `Launching skill: ...`, 12 KB gövde yüklendi |
| `app-developer` | `react-native-best-practices` | **BAŞARILI** (pilot sırasında) |
| `test-engineer` | `react-native-testing` | **BAŞARILI** (pilot sırasında) |

**`mobile-qa` sorusu kapandı: `tools:` yokluğu `Skill`'i miras olarak VERİYOR.** Bu ajan
tanımı bilerek `tools:` allowlist'i kullanmıyor (kısıtlayıcı allowlist daha önce Mobile
MCP'yi bozmuştu) ve yerine `disallowedTools: Edit, Write` koyuyor. `Skill` bu
yapılandırmada araç havuzunda **baştan tanımlı** olarak geldi; `ToolSearch` gerekmedi.
Mobile MCP erişimi de bozulmadı (48 deferred araç, 3 şema yüklendi, hiçbiri çağrılmadı).

**Kritik kontrol probe'u — asıl kanıt bu.** `Skill(skill="this-skill-does-not-exist")`
çağrısı `Unknown skill: this-skill-does-not-exist` döndürdü; yani **argüman seviyesinde**
ret. Araç yok olsaydı dispatch seviyesinde "does not offer this tool here" sınıfı bir hata
alınırdı. İki başarılı çağrı tek başına "önceden yüklenmiş liste" ile de açıklanabilirdi;
canlı registry doğrulaması olduğunu gösteren şey bu ret.

### Yükleme asimetrisi — ölçüldü (2026-11-28), Phase 2'de yeniden doğrulandı

Önceki turlarda "ajan tanımı anında yüklenmiyor" diye kaydedilmişti ve dosyaların izlenip
izlenmediği doğrulanmamıştı. Artık ikisi ayrı ayrı ölçüldü ve **farklı davranıyorlar**:

| Dosya | Yeni başlatılan alt-ajana nasıl gelir | Kanıt |
|---|---|---|
| `.claude/agents/*.md` | **Diskten taze** | `app-developer`'a aynı oturumda `Skill` eklendi; probe'da araç havuzunda göründü (`Launching skill: codebase-design`) |
| `CLAUDE.md` | **Oturum başındaki hâliyle** (önbellekten) | Aynı probe: enjekte kopyada `## Proje Skills` ve `### Onaysız yürütülür` **yok**; diskte `grep -n` ile 142. ve 187. satırda **var** |

Yani `tools:` değişikliği hemen etkili oluyor, `CLAUDE.md` kural değişikliği olmuyor.

**Phase 2'de bağımsız olarak yeniden doğrulandı.** `mobile-qa` ve `ios-build-engineer`
probe'ları ikisi de aynı şeyi bildirdi: enjekte edilen `CLAUDE.md` kopyalarında "Şu an
onaylı tek skill" yazıyordu ve üç satırlık Proje Skills tablosu ile "İki Callstack
skill'inin sınırları" bölümü **yoktu**; diskten okuduklarında **vardı**. Buna karşılık her
iki ajan da kendi `.md` tanımının oturum içinde eklenen `## Skills` bölümünü **taze** gördü.
Asimetri iki bağımsız ajanla, iki farklı dosyada teyit edilmiş oldu.

**Pratik sonuç Phase 2'de uygulandı:** iki Callstack skill'inin sınırları yalnızca
`CLAUDE.md`'ye değil, dört ajan tanımının gövdesine de yazıldı — çünkü oturum içinde yalnızca
ajan `.md` dosyası alt-ajana ulaşıyor.

**Sonuç — kural yazmak yetmez.** Oturum içinde `CLAUDE.md`'ye eklenen bir kural alt-ajanda
geçerli değildir. Üç yoldan biri gerekir: oturumu yeniden başlatmak, kuralı ajanın görev
metninde tekrarlamak, ya da ajana `CLAUDE.md`'yi diskten okumasını söylemek. Üçüncüsü
`app-developer.md` ve `test-engineer.md` gövdelerine kalıcı not olarak yazıldı.

**`GLOSSARY.md` ikamesi doğrulandı — ama bu asimetri sayesinde.** Probe'da `app-developer`
eksik dosyayı (`GLOSSARY.md`) buldu, WordSwipe karşılığını terimleriyle verdi ve kaynağı
`CLAUDE.md:164-167`'den birebir alıntıladı. **Diskten okuyarak** buldu; enjekte kopyasında o
bölüm yoktu. Yani ikame erişilebilir, fakat ajanın diske bakması şartıyla — bu yüzden disk
okuma notu eklendi.

### `typescript-lsp` plugin'i — proje kapsamında etkinleştirildi, binary proje içinde

| | |
|---|---|
| Kaynak | `anthropics/claude-plugins-official`, `plugins/typescript-lsp` |
| Sürüm / lisans | 1.0.0, Apache-2.0, yazar Anthropic |
| İçerik | 3 dosya (`plugin.json`, `LICENSE`, `README.md`) — **yalnızca yapılandırma, kod yok** |
| Etkinleştirme | `.claude/settings.json` → `enabledPlugins` (proje kapsamı, commit'li) |
| Dil sunucusu | `typescript-language-server@5.2.0`, Apache-2.0, `.claude/lsp-runtime/` |
| Ayrıntı | `.claude/lsp-runtime/README.md` |

**Kurulum öncesi ölçülen durum:** yalnızca marketplace klonlanmıştı, plugin **kurulu
değildi** (`installed_plugins.json` ve `cache/` yok), `enabledPlugins` hiçbir settings
dosyasında yoktu, binary sistemde hiçbir yerde yoktu ve oturumda **hiçbir LSP aracı** yoktu.

**Node uyumsuzluğu — plugin README'sini birebir izlemek kırardı.** README `npm install -g
typescript-language-server typescript` diyor; bu (a) global kurulum, yasak, (b) sürüm
sabitlemiyor, yani 6.1.0 kurardı. 6.x `engines.node >= 22.22.2` istiyor, bu makinede Node
**v22.15.0** var. 5.2.0 (`node >= 20`) Node'umuzla uyumlu en yeni sürüm.

**Neden `.claude/lsp-runtime/`:** global kurulum ve uygulamanın `package.json`'ı yasak
olduğu için sunucu kendi `package.json` ve lockfile'ı olan izole bir pakette duruyor; app'in
bağımlılık ağacını, build'ini veya bundle'ını etkilemesi mümkün değil. `node_modules`
gitignore'da (2,2 MB), yalnızca manifest ve lock commit'li.

**Doğrulanan ile doğrulanmayan — ikisi farklı şey:**

Dil sunucusunun kendisi LSP/stdio üzerinden doğrudan sürüldü ve **her isteğe yanıt verdi**:

| İşlem | Kanıt |
|---|---|
| `initialize` | `definitionProvider`, `referencesProvider`, `documentSymbolProvider`, `workspaceSymbolProvider` → hepsi true |
| Go to definition | `QuizScreen.tsx:77` (`generateQuiz` çağrısı) → `quizGenerator.ts:21` (bildirim) |
| Find references | `generateQuiz` için **14** referans: `quizGenerator.ts:21`, `QuizScreen.tsx:18,77`, `scripts/quiz-test.ts`'te 11 |
| Document symbols | `AppContext.tsx`'te 18 üst düzey sembol: `reducer`@307, `deriveFromProgress`@261, `srsInterval`@27, `SRS_INTERVALS`@24 |
| References (SRS reducer) | **2** referans, ikisi de `AppContext.tsx` içinde (307, 699) |
| Hover / tip bilgisi | `function reducer(state: AppState, action: Action): AppState` |
| Workspace symbol | `generateQuiz` → 1, `deriveFromProgress` → 1 |
| Diagnostics | Temiz dosya → **0**; aynı dosyaya **yalnızca bellekte** 2 tip hatası enjekte edilince → **3** (TS2322, TS2345, TS6133). Disk değişmedi. |

Diagnostics çifti bilinçli olarak **kırmızı-yeşil**: temiz dosyada 0 raporlayan bir kanal tek
başına hiçbir şey kanıtlamaz, bu yüzden başarısız varyant gerekti.

**LSP aracı (`LSP` tool) DOĞRULANMADI ve oturum içinden doğrulanamaz.** Araç, bir code
intelligence plugin'i kurulup etkin olana kadar pasif kalıyor ve bu oturumda yoktu. İki adım
kaldı: `claude plugin install ... --scope project` (`claude` CLI kurulum kabuğunun
PATH'inde yok) ve Claude Code'u runtime'ın `bin`'i PATH'te olacak şekilde başlatmak (bu
**kabuk oturumu** PATH'i, sistem PATH'i değil). Yukarıdaki tablo **sunucunun** çalıştığını
kanıtlar, **aracın** çalıştığını kanıtlamaz.

**Bağımsız güvenlik incelemesi (Phase 3).** Her iki kurulum için de **saklanması güvenli**
sonucu verildi; P0/P1 enjeksiyon bulgusu yok. İki yararlı ek doğrulama:

- `typescript-language-server@5.2.0`'ın **geçişli bağımlılığı sıfır** — paket rollup ile
  bundle'lanmış, lockfile integrity hash'i (`sha512-K+Fu46Sg...`) tüm kapanışı tek blob
  olarak kapsıyor. Resmî registry, mirror yok, `install`/`postinstall` script'i yok.
  Yan etki: `npm audit` bundle'lanmış geçişli bağımlılıkları **hiç göremez** — bu bir
  görünürlük sınırı, güvenlik açığı değil.
- `.claude/` altındaki hiçbir dosya TypeScript programına dahil değil:
  `npx tsc --noEmit --listFiles | grep -c "/\.claude/"` → **0**. `tsconfig.json`'da `include`
  yok, varsayılan `**/*` nokta ile başlayan dizinleri atlıyor. Yani vendor edilen
  `condition-based-waiting-example.ts` beş kapıyı etkileyemez.
- **İzolasyon tek yönlü.** Sunucu kendi TypeScript'ini bundle etmiyor, projenin
  `typescript@5.9.3`'ünü kullanıyor. Yani runtime app'i etkileyemez, ama app'in
  `node_modules`'ından kod yükler. Yeni bir risk değil (`tsserver` zaten güvenilen kod),
  fakat "izole" ≠ "sandbox".
- **P2 — `enabledPlugins` commit'li.** `.claude/settings.json` paylaşılıyor, yani depo her
  klonlayan adına "bu plugin etkin olsun" diyor. Hafifletici: Anthropic imzalı, Apache-2.0,
  yalnızca config, kod ve hook yok; ayrıca proje ayarları güven istemine tabi. Commit'li
  girdinin otomatik indirmeye yol açıp açmadığı **doğrulanamadı**.
- **P2 — PATH sertleştirmesi uygulandı.** İnceleme, `node_modules/.bin`'in tamamını PATH'in
  **önüne** eklemenin her `Bash` çağrısını etkileyebileceğini (ileride oraya kurulan bir
  paket `npm`/`node`/`git` adlı bir bin getirirse gölgeleme) belirtti. Düzeltildi:
  PATH'e artık yalnızca tek bir shim içeren `.claude/lsp-runtime/bin/` giriyor.

**Ajan `tools:` alanına bilerek dokunulmadı.** Claude Code dokümantasyonuna göre `tools:` bir
allowlist; `tools: Read, Edit, Write, Bash, Skill` diyen dört ajan `LSP`'yi **almaz**, açıkça
yazılması gerekir. Ama bu depoda o alanı düzenlemenin ajanı sessizce bozduğu **ölçüldü**
(`mobile-qa`'da kısıtlayıcı allowlist `ToolSearch`'ü kaldırıp tüm Mobile MCP erişimini
bozmuştu). Oturumda var olmayan bir araç adını kırılgan bir alana eklemek doğrulanamaz bir
değişiklik olurdu; araç görünür olunca yapılacak. `mobile-qa` `tools:` bildirmediği için
`LSP`'yi otomatik miras alacak.

### Superpowers — üç beceri proje kapsamına alındı

| | |
|---|---|
| Kaynak | https://github.com/obra/superpowers |
| Sürüm | **v7.0.2**, tag commit `22f0b463e7a5e579904dd6211a520321035526f7` |
| Lisans | MIT, Copyright (c) 2025 Jesse Vincent — her skill dizinine kopyalandı |
| Alınanlar | `systematic-debugging`, `test-driven-development`, `verification-before-completion` |
| Bütünlük | 9 skill dosyası + 3 LICENSE, hepsi byte-özdeş; blob SHA'ları `SOURCE.md`'lerde |
| Plugin | **Yeniden kurulmadı, çoğaltılmadı, değiştirilmedi.** Kullanıcı düzeyi ayar, global hook ve başka projeler ellenmedi |

**Neden plugin'e güvenmek yerine dosya kopyası — asıl gerekçe.** Plugin'in etkinliği bu
depoda **oturumlar arasında değişti**: aynı günün erken bir oturumunda skill'leri
`Unknown skill` veriyordu, sonraki oturumlarda bloklayan `SessionStart` hook'u çalıştı ve 15
skill havuzda göründü. Etkinlik **oturum başına bir olgu**, kalıcı değil. Dolayısıyla
ajanların bu üçe erişimini plugin'e bağlamak erişimi belirsiz yapar. Proje kopyası: bilinen
bir sürüme sabit, hash'le denetlenebilir, WordSwipe sınırları yanında yazılı ve her zaman
mevcut.

**Koordinasyon katmanını da dışarıda bırakıyor.** Plugin'in `SessionStart` hook'u
`using-superpowers`'ı `<EXTREMELY_IMPORTANT>` sarmalıyla enjekte ediyor; o doküman
"uygulanabilecek her skill'i MUTLAKA yükle" diyor ve ilk adım olarak `brainstorming`'i
adlandırıyor.

> **DÜZELTME — bu paragrafın ilk hâli referans zincirini yanlış kurmuştu.** Phase 3 güvenlik
> incelemesi zinciri izledi, koordinatör `grep` ile doğruladı. Gerçek durum:
>
> | Skill | Zincirle erişilebilir mi? |
> |---|---|
> | `writing-plans`, `executing-plans`, `using-git-worktrees`, `subagent-driven-development`, `requesting-code-review` | **Evet** — `brainstorming` → `writing-plans` → `executing-plans` üzerinden |
> | **`finishing-a-development-branch`** | **Evet** — `executing-plans` ve `subagent-driven-development` ona açıkça atıf yapıyor |
> | **`dispatching-parallel-agents`** | **HAYIR.** Ona atıf yapan tek dosya kendi `SKILL.md`'si ve `using-superpowers/references/codex-tools.md` (Codex harness referansı, Claude Code değil) |
>
> Yani ilk yazımda **yanlış riski öne çıkarmıştım.** `dispatching-parallel-agents` yalnızca
> "uygulanabilecek her skill'i yükle" genel kuralıyla erişilebilir, adlandırılmış bir
> zincirle değil. Asıl keskin risk **`finishing-a-development-branch`**: içinde
> `git merge`, `git branch -d`, `git branch -D`, `git push -u origin` ve
> `git worktree remove` var — dördü `CLAUDE.md`'nin **açık onay ister** listesinde. Ve o,
> zincirle gerçekten erişilebilir.

Üç skill'i kopyalamak onaylanan üçünü alıp bu katmanı dışarıda bırakıyor.

**Kayda değer olumlu sonuç: üçlü, kendi bağımlılıkları açısından KAPALI bir küme.**
`systematic-debugging` tam olarak iki skill'e atıf yapıyor ve ikisi de onaylı. Hiçbiri
`brainstorming`, `writing-plans`, `using-git-worktrees`,
`finishing-a-development-branch` veya `dispatching-parallel-agents`'a atıf yapmıyor. Küme
dışı tek anma `writing-skills`, `writing-good-tests.md`'de ajan talimatlarının nasıl test
edildiğine dair bir parantez içi — bağımlılık değil.

**Kalan risk, kullanıcının kararına bırakıldı — ama ilk yazdığımdan DAHA KÜÇÜK.** Plugin
kullanıcı düzeyinde etkin kaldığı sürece hook yine çalışacak ve alt-ajanlar 15 skill'in
tümünü görmeye devam edecek (skill listesi oturum kapsamlı — ölçüldü). Bunu kapatmak
kullanıcı düzeyi bir değişiklik olur ve `CLAUDE.md`'nin onay kapısına tabidir; bu turda
yapılmadı.

> **DÜZELTME.** Bu paragrafın ilk hâli, enjekte edilen "her skill'i MUTLAKA yükle"
> zorunluluğunun alt-ajanlara da ulaştığını ima ediyordu. `using-superpowers/SKILL.md`'nin
> kendi metni bunu çürütüyor — 6-8. satırlar, `<EXTREMELY-IMPORTANT>` bloğundan **önce**:
>
> ```
> <SUBAGENT-STOP>
> If you were dispatched as a subagent to execute a specific task, ignore this skill.
> </SUBAGENT-STOP>
> ```
>
> ve son bölümü `User instructions (CLAUDE.md, AGENTS.md, ...) take precedence over skills`
> diyor. Yani doküman (a) alt-ajanlar üzerinde hiç yetki iddia etmiyor ve (b) kendini
> `CLAUDE.md`'nin altına koyuyor. Alt-ajan tarafındaki kalan şey bir **görünürlük/cazibe
> yüzeyi** (ajan onaysız bir skill yükleyebilir), bir **talimat** değil. Zorunluluk asıl
> olarak **ana oturuma** iniyor.

Proje kopyaları bu görünürlüğü azaltmaz, yalnızca **onaylı üçün erişimini plugin'den
bağımsız** kılar.

**Sapma tespiti yok — kayda geçiriliyor.** Vendor edilen kopyalar v7.0.2'ye sabit; plugin
depo dışında yaşıyor ve kendi başına senkronize oluyor. İkisi bugün byte-özdeş (incelemede
diff'lendi), ama plugin ileride güncellenirse önekli kopya hiçbir `SOURCE.md`'nin tarif
etmediği denetlenmemiş metne dönüşür ve bunu yakalayacak bir mekanizma **yok**. Şüphe
halinde `SOURCE.md`'lerdeki hash komutunu çalıştırıp plugin kopyasıyla karşılaştır.

### Superpowers plugin etkinliği — 2026-11-28'de ETKİN ölçüldü (önceki kayıt artık geçerli değil)

**Bu bölüm bir düzeltmedir.** Aşağıdaki "etkin değil" ölçümü aynı gün *daha erken* bir
oturumda yapılmıştı ve o oturum için doğruydu. Phase 2 oturumunda durum **değişti**:

| | |
|---|---|
| Durum | **Etkin.** Bloklayan `SessionStart` hook'u çalıştı ve içeriğini oturuma enjekte etti |
| Kanıt | 15 superpowers skill'i (`superpowers:brainstorming`, `superpowers:systematic-debugging`, …) oturum skill listesinde göründü; önceki turda bunlar `Unknown skill` veriyordu |
| Alt-ajan görünürlüğü | `mobile-qa` probe'u bunları kendi listesinde de gördü — yani alt-ajanlara da ulaşıyor |
| Bu turda yapılan | **Hiçbir şey.** Kullanıcı açıkça "etkinleştirme veya kaldırma" dedi; yalnızca durum yeniden ölçüldü ve kaydedildi |

**Ders — "etkin değil" kalıcı bir olgu değil, oturum başına bir ölçümdür.** Hesap
senkronizasyonuyla kurulmuş bir plugin, proje deposunda hiçbir şey değişmeden iki oturum
arasında etkin hâle gelebilir. Dolayısıyla bu dosyadaki plugin etkinlik kayıtlarının yanına
hangi oturumda ölçüldüğü yazılmalı; aksi hâlde eskimiş bir "güvenli" kaydı doğru sanma riski
var.

**Çatışma notu.** `superpowers:using-superpowers` "bir skill %1 ihtimalle uygulanıyorsa
MUTLAKA yükle" diyor. Bu, `CLAUDE.md`'nin **onaylanmış üç skill** listesiyle çatışır.
`CLAUDE.md` üstündür — zaten `using-superpowers`'ın kendisi de kullanıcı talimatlarının
skill'lerin üstünde olduğunu söylüyor. Onaylı liste dışındaki skill'ler bu turda
yüklenmedi.

### Önceki kayıt (aynı gün, daha erken oturum) — diskte kurulu, o oturumda etkin DEĞİL

2026-11-28'de salt okunur olarak araştırıldı. Kurulmadı, kaldırılmadı, değiştirilmedi.

| | |
|---|---|
| Ne | `superpowers` **v7.0.2** — yazar Jesse Vincent (obra), MIT |
| Kaynak | https://github.com/obra/superpowers |
| Nasıl geldi | **Hesap senkronizasyonu** ile kurulu plugin; ortamla gelen (CLI'a paketli) bir şey değil. Yol: `~/.claude/plugins/synced/<uuid>_<uuid>/<uuid>/` |
| Marketplace | `known_marketplaces.json`'da **yok** — orada yalnızca `claude-plugins-official` kayıtlı |
| Kapsam | Kullanıcı düzeyi (`~/.claude/`), proje deposunda hiçbir izi yok |
| İçerik | 15 skill: `brainstorming`, `systematic-debugging`, `test-driven-development`, `writing-plans`, `executing-plans`, `using-git-worktrees`, `finishing-a-development-branch`, `dispatching-parallel-agents`, `subagent-driven-development`, `requesting-code-review`, `receiving-code-review`, `verification-before-completion`, `writing-skills`, `using-superpowers`, `diagnosing-superpowers` |
| Hook | **`SessionStart`, `async: false` (bloklayan)**, `matcher: startup|clear|compact`, `hooks/run-hook.cmd session-start` çalıştırıyor |

**Etkinlik — ölçüldü, varsayılmadı.** Skill'leri bu oturumda **çağrılamıyor**:

```
Skill(skill="using-superpowers")                 → Unknown skill: using-superpowers
Skill(skill="finishing-a-development-branch")    → Unknown skill: finishing-a-development-branch
```

`~/.claude.json`'da yalnızca `pluginUsage.superpowers@synced` kaydı var (`usageCount: 1`,
`lastUsedNumStartups: 0`); `enabledPlugins` girdisi **yok**. Yani plugin diske senkronize
edilmiş ama bu oturum/proje için etkinleştirilmemiş — dolayısıyla bloklayan `SessionStart`
hook'u da çalışmıyor.

**Önceki bir değerlendirmenin düzeltmesi.** Bir inceleme turunda `finishing-a-development-branch`'in
`app-developer`'dan erişilebilir olduğu değerlendirildi. **Yanlış** — yukarıdaki iki probe
bunu çürütüyor. Doğru olan kısım şu: alt-ajan skill kaydı **oturum kapsamlıdır**, yani bir
ajan proje `.claude/skills/`'iyle sınırlı değil; oturumda kayıtlı commit/push yapabilen
skill'leri (`ship-local`, `steward`, `update-config`, `code-review`) görür. Bunlar CLI'a
paketli olduğu için diskte aranarak bulunamaz — bu yüzden "diskte yok" ile "oturumda yok"
ayrı ayrı ölçülmeli.

Superpowers'ın etkinleştirilmesi yeni bir hook getireceği için `CLAUDE.md`'nin onay kapısına
tabidir. Bu turda değerlendirme dışı.

### Öncelik

Her üç kaynak için de `CLAUDE.md` üstündür. Ayrıntı: `CLAUDE.md` → `## Proje Skills`.

---

## 7c. Salt okunur pilot bulguları (2026-11-28, Phase 2)

İki Callstack skill'i kurulduktan sonra gerçekten çağrılarak pilot incelemeler yapıldı.
**Hiçbir uygulama kodu değiştirilmedi.** Aşağıdakiler bulgudur, yapılmış iş değil.

### `react-native-best-practices` pilotu — Flashcard + Quiz + AppContext

Çağrı kanıtı: `app-developer` ajanı `Skill(skill="react-native-best-practices")` çağırdı →
`Launching skill: react-native-best-practices`. Açtığı referanslar: `SOURCE.md`,
`js-lists-flatlist-flashlist.md`, `js-atomic-state.md`, `js-animations-reanimated.md`,
`js-memory-leaks.md`. Profiler gerektiren dört referansı bilerek **açmadı** — okumak ölçüm
üretmeyecek, yalnızca sayı uydurma iznini çağıracaktı.

**(A) ÖLÇÜLMÜŞ performans bulgusu: SIFIR — ve olamaz.** Profiler yok. Bu kovada tek bir FPS,
frame-timing, TTI, bundle veya heap sayısı yok. Doğrulanan şeyler yalnızca *yapısal
olgulardı* (bağımlılık yoklaması, `babel.config.js`, 17 context tüketicisi, tek
`value={...}` TextInput, 1001 kelime, `tsc` EXIT=0).

**(B) STATİK ÇIKARIM — etki sırasına göre.** Her biri koordinatör tarafından dosyadan
doğrulandı:

| # | Yer | Mekanizma | Güven |
|---|---|---|---|
| **B1** | `FlashcardScreen.tsx:378` + `:384-388` | `getDailyWords()` render gövdesinde çağrılıyor ve `newWords.slice(...)` ile **her seferinde yeni dizi kimliği** döndürüyor → effect bağımlılığı her render başarısız → `prefetchEnrichments` yeniden tetikleniyor → ders kelimesi başına bir AsyncStorage round-trip (in-memory memo katmanı yok), cache miss'te 20'ye kadar `fetch`. Her render ayrıca ~1001 kelimelik filtreyi yeniden koşuyor | ~~YÜKSEK~~ → **DÜZELTİLDİ: bugün ULAŞILAMAZ.** Phase 3 pilotu beş giriş yolunun tamamının boş olmayan `SET_SESSION_WORDS` dispatch ettiğini kanıtladı; fallback savunma amaçlı ölü dal. Bkz. § 7d Pilot 1 |
| **B2** | `AppContext.tsx:820` | Provider `value` satır içi nesne literali; her commit'te kimlik değişiyor → **17 tüketici** yeniden render'a uygun hâle geliyor. Dört accessor da her render yeniden tanımlanıyor | **YÜKSEK** |
| **B3** | `AppContext.tsx:739-745` | Her commit'te tüm persistable state için senkron `JSON.stringify` (büyüyen `wordProgress` haritası dahil); debounce yok, diffing yok. 700 ms cevap-geri-bildirim penceresine denk geliyor | YÜKSEK (mekanizma), etki `wordProgress` boyutuna bağlı |
| **B4** | `FlashcardScreen.tsx:201-236` | Kart sürükleme `PanResponder` + `pan.setValue` ile **JS thread**'de; B1/B2/B3 ile doğrudan yarışıyor | ORTA-YÜKSEK |
| **B5** | `QuizScreen.tsx:74-79` → `quizGenerator.ts:30` | `generateQuiz` **her soru için** tüm seviye havuzunu kopyalayıp sıralıyor; mount effect'inde senkron | ORTA |
| **B7** | `AppContext.tsx:261-272` | `deriveFromProgress` her progress action'ında tüm `wordProgress` anahtarlarını yürüyor. **Kasıtlı invariant** — satır 66-68 bunu koruyor, `srs-test.ts` kapıda. Doğruluk > allocation; değiştirme önerilmiyor | YÜKSEK (mekanizma), etki düşük |
| **B8** | `QuizScreen.tsx:172-178` | Temizlenmeyen 700 ms timer; kullanıcı o pencerede çıkarsa `finishQuiz` yine çalışıp terk edilmiş ekranda `navigation.replace('Results')` çağırıyor. React 19 artık uyarmıyor → sessiz. Perf'ten çok **doğruluk** bulgusu | ORTA |

**Kasıtlı bulgu-olmayanlar — statik incelemenin yanlış pozitiflerinden kaçınıldı:**

- **Liste optimizasyonu: bu iki ekran için rapor edilecek şey yok.** İkisinde de
  `FlatList`/`SectionList`/`ScrollView` **yok** (doğrulandı: her ikisi 0 eşleşme).
  Flashcard üç görünüm, Quiz dört seçenek render ediyor. **FlashList önerisi buraya hiç
  uygulanmıyor** — `MyWordsScreen`/`DifficultWordsScreen` (ikisi zaten `FlatList`
  kullanıyor) ve `StatsScreen` kapsam dışıydı.
- **`theme` prop churn'ü yok.** `getTheme` (`src/utils/theme.ts:55`) modül singleton'ı
  döndürüyor, taze nesne değil → kimlik kararlı. Bu kontrolü atlayan bir inceleme burada
  **yanlış pozitif** üretirdi.
- `key={currentIndex}` remount'u kasıtlı state-reset mekanizması; `PanResponder`'ın `isTop`
  kapanışı için stale-read yolu yok (skill'in "stale closure'ları spekülatif raporlama"
  guardrail'i uygulandı).
- **Ekran geçişleri zaten native.** `createNativeStackNavigator` + `react-native-screens`
  kurulu. Geçişte düzeltilecek bir şey yok; kalan maliyet gelen ekranın mount JS'i, yani
  B1 ve B5.

**Yanlışlanabilirlik için kayda değer:** B2'nin ölçüm notu, arka plan ekranlarının
dondurulmuş olup olmadığına bağlı. Arandı: `src/` ve `app.json` içinde **hiçbir yerde**
`freezeOnBlur`, `react-freeze` veya `detachInactiveScreens` yapılandırması yok —
`AppContext.tsx:799`'da ekranların *"frozen by react-freeze"* olduğunu söyleyen **bayat bir
yorum** var. Yorum, yapılandırılmamış bir davranışı tarif ediyor. `CLAUDE.md` gereği
önceden var olan bu duruma dokunulmadı; yalnızca bildiriliyor.

**Kapsam dışı bırakılanlar, açıkça:** Zustand/Jotai (B2 için skill önerisi), React Compiler,
FlashList — hepsi yeni bağımlılık/mimari değişiklik, onay kapılı. B2 için **kapsam içi
asgari alternatif var ve sınırı dürüstçe yazıldı**: `useMemo` + `useCallback` kimlik
churn'ünü kaldırır ama `state` zaten her action'da değiştiği için bir quiz cevabının tüm
tüketicileri render etmesini **durdurmaz**; onu durduracak şey context'i state ve
dispatch/accessor olarak ikiye bölmek, ki bu yapısal bir değişiklik — bildirildi,
önerilmedi. B4 için **anlamlı kapsam içi alternatif yok**: Reanimated 4.2.1 ve worklets
0.7.2 zaten kurulu olduğu için bağımlılık sorunu değil, ama çalışan bir flashcard'ın
jest/animasyon katmanını yeniden yazmak tam olarak `CLAUDE.md`'nin yasakladığı "alakasız
refactor". Bildir, başlama.

### `react-native-testing` pilotu — QuizScreen bileşen testi uygulanabilirliği

Çağrı kanıtı: `test-engineer` ajanı `Skill(skill="react-native-testing")` çağırdı →
`Launching skill: react-native-testing`. Açtığı referanslar: `SOURCE.md`,
`references/api-reference-v14.md`, `references/anti-patterns.md`. v13 referansı bilerek
açılmadı (yönlendirme v14 diyor).

**Tek cümlelik sonuç: skill'in en yüksek öncelikli sorgusu bu kod tabanında hiçbir şeyi
bulamıyor.**

**Kök neden — ölçüldü, koordinatör tarafından bağımsız doğrulandı.** `src/` ağacının
tamamında **sıfır** erişilebilirlik propu var:

```
grep -rn "accessibilityRole|accessibilityLabel|accessibilityHint|aria-label|role=|testID|accessible=" src/ | wc -l
→ 0
```

`TouchableOpacity` varsayılan olarak bir erişilebilirlik *öğesidir*, fakat **rol taşımaz**;
RNTL'in `*ByRole` sorgusu açık `role`/`accessibilityRole` propu arar. Skill'in *"View needs
`accessible={true}` (or use `Pressable`/`TouchableOpacity`)"* satırı öğe **statüsü**
hakkındadır, rol **ataması** hakkında değil — "TouchableOpacity otomatik `role="button"`
olur" diye okunmamalı.

Sonuç: `getByRole` hiçbir şey bulmuyor, `getByLabelText` de bulmuyor. Her etkileşim
`getByText`'e düşmek zorunda; `getByTestId` ise zaten yok.

| # | Konu | Bugünkü durum |
|---|---|---|
| 1 | Aynı çeviri iki seçenek olmamalı | **Desteklenmiyor** — seçenekler rolsüz/etiketsiz `TouchableOpacity`; sayılamıyor bile. Ayrıca **yanlış katman**: `scripts/quiz-test.ts` Q1/Q2 bunu 200 iterasyonla, gerçek `generateQuiz`'i import ederek zaten kapsıyor |
| 2 | Doğru cevap davranışı | **Etkileşim desteklenmiyor**; sayaçlar etiketsiz çıplak sayı, `getByText('0')` çoklu eşleşmeden patlar |
| 3 | Yanlış cevap davranışı | **Assertion destekleniyor** (`'Doğru cevabı seçmeye devam et'` gerçek bir `Text`), presleme desteklenmiyor |
| 4 | XP hesaplaması | **Kısmen** — `+{amount} puan` sorgulanabilir, ama popup hep mount'lu ve `amount` sıfırlanmıyor → **"XP verilmedi" UI'dan hiç gözlemlenemiyor** |
| 5 | Sonraki soruya geçiş | **Destekleniyor** — prop değişikliği gerekmeyen tek madde (`2 / 11` ilerleme metni) |
| 6 | Quiz tamamlanma ekranı | **Bu ekranda yok** — `finishQuiz` → `navigation.replace('Results')`; navigation stub assertion'ı, RNTL sorgusu değil |
| 7 | Erişilebilirlik rolleri/etiketleri | **Tamamen desteklenmiyor** — başlık bulgu bu |
| 8 | Gerekli `testID`'ler | **Yaklaşık sıfır** — ihtiyaç `role` + `aria-label`, `testID` değil |

**En önemli strateji sonucu.** RNTL bir gün kurulursa süit **`getByTestId` etrafında
yazılmamalı**. Eksik rolleri `testID` ile aşmak testleri yeşil yapar ama VoiceOver
kullanıcıları ve Mobile MCP bozuk kalır: erişilebilirlik açığını *görünür bir boşluktan
savunulan bir boşluğa* çevirir. Doğru sıra: önce a11y proplarına karar ver ve uygula
(onay kapılı `src/` değişikliği), **sonra** rol tabanlı testleri yaz.

Ayrıca: `AppProvider` yalnızca `children` alıyor ve AsyncStorage'dan hidrate oluyor —
başlangıç durumu enjekte etmenin yolu yok. Bir QuizScreen testi ya AsyncStorage mock'unu
tohumlamak ya da testte elle context kurmak zorunda kalır; ikincisi `scripts/srs-test.ts`
için `CLAUDE.md`'de zaten işaretli olan **sapma** hatasını birebir yeniden üretir.

### İncelenen iki mevcut bulgu — ikisi de DÜZELTİLMEDİ

**A. Quiz XP guard.** `src/screens/QuizScreen.tsx:155`'te
`dispatch({ type: 'ADD_XP', amount: BASE_XP })`, `isFirstAttempt` dalının **dışında**
(o dal 162'de başlıyor). Yani yanlış-sonra-doğru cevap **tam base XP** alıyor, ama doğru
biçimde "öğrenildi" sayılmıyor (`MARK_WORD_LEARNED` yerine `SCHEDULE_WORD_REVIEW`).

**Yeni ayrıntı — daha önce kayıtlı değildi:** sızıntı base XP'den **daha geniş**.
`setStreak(newStreak)` de (satır 148) koşulsuz; yani retry yolu seriyi de ilerletiyor.

> **DÜZELTME (Phase 3, § 7d Pilot 2).** Yukarıdaki cümlenin devamı olarak ilk turda
> "her-üçüncü-doğru bonusunu kazanabiliyor" yazılmıştı; bu **yanlış ifade edilmişti.**
> `QuizScreen.tsx:184`'teki `setStreak(0)` her yanlış dokunuşta koşulsuz çalıştığı için retry
> anında `streak === 0` ve `newStreak === 1` olur → o cevapta bonus **yok**. Sızıntı
> **dolaylı**: retry seriyi 1'e taşır, sonraki iki ilk-deneme-doğru bonusu **bir soru erken**
> kazanır. "Retry cevabında bonus" diye yazılacak bir test yanlış gerekçeyle geçerdi.

Bunu yakalayacak test: en ucuzu, `computeAnswerXp({ isFirstAttempt, streak,
streakBonusEnabled })` saf fonksiyonu + mevcut `tsx` harness'ında bir süit. **Bugün var
olamaz**, çünkü matematik `handleSelect` içinde gömülü. Beş süitin hiçbiri XP'ye
dokunmuyor.

**Kararı kullanıcı verir, ajan vermez.** Doğru davranışın en az üç okuması var: retry'de
hiç XP yok / azaltılmış XP / bonussuz yalnızca base. Biri seçilmedi.

**B. Erişilebilirlik açığı.** 2026-11-27 `mobile-qa` turunda Quiz ekranının a11y
hiyerarşisi butonları yayımlamadığı için seçenek metinleri ekran görüntüsünden okunmak
zorunda kalmıştı. Kök neden yukarıdaki sıfır-prop olgusu. İki gerçek a11y kusuru:
ikon-only kapatma butonunun **hiç erişilebilir adı yok**, ve iki skor sayacı anonim çıplak
sayı.

Bunu yakalayacak **tekrar kullanılabilir, kategori bazlı** çözüm (yeni bağımlılık
gerektirmez, `CLAUDE.md`'nin tercih ettiği biçim): `scripts/` tarzında statik bir invariant
— *"`onPress` taşıyan her `TouchableOpacity`/`Pressable` bir rol ve erişilebilir ad
taşımalı"*, `src/` üzerinde sayılır, sıfır ihlal assert edilir.

**İki bulgu birbirini besliyor:** XP guard'ı simulator turunda aritmetikle çıkarmak
gerekmişti, çünkü hiçbir XP yüzeyi etiket taşımıyor.

---

## 7e. Phase 4 — LSP aktivasyonu ve Superpowers sadeleştirmesi (2026-11-28)

### `claude` CLI bulundu — Phase 3 engeli kalktı

Phase 3'te "CLI kabuk PATH'inde yok" diye bırakılmıştı. VS Code uzantısı binary'yi
paketliyor:

```
~/.vscode/extensions/anthropic.claude-code-2.1.332-darwin-arm64/resources/native-binary/claude
```

Sürüm 2.1.332, tam `plugin` alt komut kümesiyle. Global kurulum veya PATH değişikliği
gerekmedi.

### typescript-lsp — proje kapsamında kurulu ve etkin

```
$ claude plugin install typescript-lsp@claude-plugins-official --scope project
✔ Successfully installed plugin (scope: project)

$ claude plugin list
  ❯ typescript-lsp@claude-plugins-official
    Version: 1.0.0   Scope: project   Status: ✔ enabled
```

`installed_plugins.json` kaydı: `gitCommitSha 0fbfda5a91f4adc311daca25acc99132f40f0b6e`,
`installPath ~/.claude/plugins/cache/claude-plugins-official/typescript-lsp/1.0.0`.

Bileşen envanteri (`claude plugin details`): **0 skill, 0 agent, 0 hook, 0 MCP sunucusu,
1 LSP sunucusu, her oturuma ~0 token maliyeti.** Yani hook/MCP eklemediği bağımsız olarak
doğrulandı.

**İki soru kesin olarak kapandı — tekrar denenmeyecek:**

| Soru | Cevap | Kanıt |
|---|---|---|
| Plugin'in `command`'ı override edilebilir mi? | **Hayır** | `claude plugin configure …` → *"has no options to set"* |
| `lspServers` bir settings anahtarı mı? | **Hayır**, plugin'e özel | Uzantıyla gelen resmî `claude-code-settings.schema.json` içinde anahtar **yok** (Phase 3'teki "okuduğum pencerelerde bulamadım" kaydı artık kesinleşti) |

Dolayısıyla **PATH tek yol.** Ve `LSP` aracı bu oturumda hâlâ **yok** (`ToolSearch` → *no
matching deferred tools found*) — beklenen sonuç: oturum `bin/` var olmadan başlatıldı.
Kalan tek adım kullanıcıda: `PATH="$PWD/.claude/lsp-runtime/bin:$PATH" claude`. Adımlar
`.claude/lsp-runtime/README.md`'de.

**LSP/stdio üzerinden yapılan sunucu testi (Phase 3) Claude Code LSP entegrasyonu DEĞİLDİR**
ve öyle sunulmuyor. O test sunucunun bu kod tabanında çalıştığını kanıtlar; araç ayrı bir
halka.

### Superpowers — yalnızca WordSwipe için kapatıldı

Doğru kol `enabledPlugins` değil, **`syncClaudeAiPlugins`**. Şemanın kendi tarifi:

> `.claude/settings.local.json` veya `--settings` içinde: indirmeler durur ve senkronize
> plugin'ler **yalnızca o workspace veya çağrı için** gizlenir (**hiçbir şey taşınmaz**).
> Proje ayarlarından (`.claude/settings.json`) **okunmaz**. Yalnızca `false` dikkate alınır.

Uygulanan: `.claude/settings.local.json` → `"syncClaudeAiPlugins": false` (mevcut
`permissions` bloğu korunarak birleştirildi).

**Neden bu yöntem güvenli:**

| Kontrol | Sonuç |
|---|---|
| Senkronize plugin sayısı | **1** — yalnızca `superpowers 7.0.2`. Yani sync'i kapatmak = Superpowers'ı kapatmak |
| Global plugin kaldırıldı mı? | **Hayır.** Disk konumu yerinde duruyor |
| `.trash`'e taşındı mı? | **Hayır.** `~/.claude/plugins/.trash` oluşmadı — şemanın söylediği gibi hiçbir şey taşınmadı |
| Diğer projeler etkilendi mi? | **Hayır.** Ayar workspace kapsamlı |
| Hesap senkronizasyonu | **Dokunulmadı.** claude.ai tarafındaki etkinlik aynı |
| Kullanıcı düzeyi ayar | **Dokunulmadı.** `~/.claude/settings.json` mtime değişmedi |
| `claude plugin list` (bu workspace'te) | **`superpowers`/`synced` bölümü YOK** — kapatma yeni çağrılarda etkili |
| `SessionStart` hook dosyası | Yerinde (blocking, `async: false`, matcher `startup|clear|compact`) — artık bu workspace'in oturumlarında **yüklenmeyecek** |

**Ölçülen mükerrer kayıt durumu.** Bu oturumda üç mantıksal skill için **altı kayıt** var:
önekli plugin kopyaları (`superpowers:systematic-debugging`, `…:test-driven-development`,
`…:verification-before-completion`) **ve** öneksiz proje kopyaları. Kapatma yeni oturumda
etkili olduğunda yalnızca **üç proje kopyası** kalacak.

**Bunun yan faydası: Phase 3'ün P1 bulgusu ortadan kalkıyor.** O bulgu,
`systematic-debugging/SKILL.md:177,189`'un Phase 4'te önekli kopyaları adıyla yüklemeyi
söylemesiydi. Önek artık çözümlenmeyeceği için talimat etkisiz kalır; koruma bir kuraldan
mekanizmaya dönüşür.

**Dürüst sınır 1:** `.claude/settings.local.json` **gitignore'da** (`.gitignore:50`), yani bu
kapatma **paylaşılmıyor**. Başka bir geliştirici klonladığında Superpowers onun oturumunda
etkin olur. Şema `syncClaudeAiPlugins`'i proje ayarlarından okumadığı için paylaşılabilir bir
yolu **yok**; workspace kapsamlı tek seçenek buydu.

**Dürüst sınır 2 — bu küt bir alet (güvenlik incelemesinin kalibrasyonu).** Anahtar
Superpowers'a özel değil, **tüm sync kanalını** kapatıyor. Bugün tek senkronize plugin
Superpowers olduğu için sonuç istenen şeye eşit; ama **yapısal olarak** eşit değil:
kullanıcı ileride claude.ai'de başka bir plugin etkinleştirirse, o plugin bu workspace'te
**sessizce yüklenmez** ve hiçbir tanı mesajı çıkmaz. Beklenmedik bir "neden bu plugin
çalışmıyor" durumunda ilk bakılacak yer burası.

**Doğrulama kullanıcıda — ve neden burada yapılamadığı artık ÖLÇÜLDÜ.** Ayar yazıldıktan
sonra taze bir alt-ajan başlatıldı ve iki kontrol probe'u koşturuldu:

| Probe | Sonuç |
|---|---|
| `Skill(skill="superpowers:test-driven-development")` | **BAŞARILI** — `Launching skill: superpowers:test-driven-development`, gövde `~/.claude/plugins/synced/965d…/skills/test-driven-development`'dan geldi |
| `Skill(skill="test-driven-development")` | **BAŞARILI** — gövde `.claude/skills/test-driven-development`'dan geldi |

Alt-ajan **15 `superpowers:` önekli skill'in tamamını** ve 3 öneksiz proje kopyasını
görüyor; yani **üç mantıksal skill için altı kayıt**. İkisi de çalıştığı için:
**`syncClaudeAiPlugins: false` oturum içinde etkili değil** ve synced plugin hâlâ
yükleniyor. Bu, Phase 1–2'de ölçülen "skill kaydı oturum kapsamlıdır" bulgusuyla tutarlı.

**Bu bir başarısızlık kanıtı değil, kapsam kanıtı.** Ayar şemaya göre "sonraki oturumlar"
için geçerli. Ama dürüst olmak gerekirse **yeni oturumda çalışacağının da kanıtı yok** —
yalnızca şema öyle diyor. Tek kesin doğrulama kullanıcının yeni bir oturum açıp skill
listesinde `superpowers:` önekli hiçbir şey olmadığını görmesi. O ana kadar bu kurulum
**"yazıldı, doğrulanmadı"** olarak kayıtlıdır.

Probe'un kendi dürüst sınırı: ayar dosyasını okumadığı için "ayar okunmuyor" ile "ayar hiç
uygulanmıyor" ayrımını yapamaz.

## 7f. Impeccable salt okunur pilotu — beş ekran (2026-11-28)

İki ajan, iki ayrı kanıt türü. Kullanıcı bunların **ayrı** raporlanmasını istedi.

- **(KOD)** — `app-developer`, yalnızca kaynak kodundan. Çağrı kanıtı:
  `Launching skill: impeccable`. Okuduğu referanslar: `mode-operate.md`, `operate.md`,
  `ios.md`, `audit.native.md`. `craft-floor.md` **okunmadı** (yalnızca UI düzenlemesi öncesi
  isteniyor, düzenleme yok). Launcher bir kez "unavailable" yoluna düşüp devam etti.
- **(GÖZLEM)** — `mobile-qa`, gerçek iPhone 17 simulator'da (`E9727C0E`), WordSwipe kurulu,
  Metro :8081.

### (KOD) Doğrulanmış sayısal bulgular

Koordinatör her sayıyı bağımsız yeniden hesapladı; **on kontrast oranı da birebir uyuştu.**

**1. Erişilebilirlik etiketi hiç yok — en büyük bulgu.** Beş ekranda
`accessibilityLabel` / `accessibilityRole` / `accessibilityHint` / `accessible=` / `testID`
toplamı **0** (her ekran için tek tek sayıldı). Etkilenen kontrol sayısı: SentenceBuilder 9,
Flashcard 13, Quiz 4, Home 6, Premium 6 touchable. `QuizScreen.tsx:245` ikon-only çıkış
butonunun **erişilebilir adı yok**. Bu, Phase 2'de ayrı bir yoldan (RNTL `getByRole`
çalışmıyor) ve 2026-11-27 mobil QA turunda (a11y ağacı buton yayımlamıyor) zaten üç kez
farklı araçla aynı noktaya çıktı.

**2. `textTertiary` token'ının kendisi hiçbir zeminde eşiği geçmiyor** — sorun ekranlarda
değil, `theme.ts:13` ve `:39`'da:

| Çift | Oran | Eşik 4.5:1 |
|---|---|---|
| `#9CA3AF` / `surface #FFFFFF` | **2.54:1** | düşük |
| `#9CA3AF` / `background #F4F4F8` | **2.31:1** | düşük |
| `#6B7280` / `surface #18182C` (dark) | **3.60:1** | düşük |
| `#6B7280` / `surfaceSecondary #23233A` (dark) | **3.16:1** | düşük |

Kullanıldığı yerler: `FlashcardScreen.tsx:312` ("Çevirmek için dokun", 12 pt),
`SentenceBuilderScreen.tsx:573/591/604/641`, `PremiumScreen.tsx:351`.

**3. Quiz geri bildirim renkleri de eşik altında** — ve bu 16 pt metin
(`QuizScreen.tsx:517`), yani "büyük metin" muafiyeti yok:

| Durum | Oran |
|---|---|
| Doğru, light (`#10B981` / `#D1FAE5`) | **2.24:1** |
| Yanlış, light (`#EF4444` / `#FEE2E2`) | **3.08:1** |
| Doğru, dark (`#10B981` / `#064E3B`) | **3.83:1** |
| Yanlış, dark (`#EF4444` / `#7F1D1D`) | **2.66:1** |

**Hafifletici ve önemli:** durum yalnızca renkle verilmiyor —
`QuizScreen.tsx:337-341`'de `checkmark-circle` / `close-circle` ikonları var. Yani renk körü
kullanıcı için ikincil bir kanal mevcut; eksik olan kontrast.

**4. Dokunma alanları 44×44 pt altında** (`ios.md` eşiği):

| Yer | Boyut | Fark |
|---|---|---|
| `QuizScreen.tsx:422-423` | 40×40 | −4 pt, `hitSlop` yok |
| `FlashcardScreen.tsx:749` | 40×40 | −4 pt, `hitSlop` yok |
| `SentenceBuilderScreen.tsx:1055` | 40×40 | −4 pt |
| `PremiumScreen.tsx:395` | 38×38 | −6 pt |
| `Button.tsx:63` `sm` | yükseklik 42 | −2 pt (`md` 52 ve `lg` 56 uyumlu) |

Beş ekranda **yalnızca bir** `hitSlop` var (`FlashcardScreen.tsx:119`, değeri 12).

**5. Dynamic Type ve Reduce Motion hiçbir yerde okunmuyor.** `src/` genelinde
`allowFontScaling`, `maxFontSizeMultiplier`, `AccessibilityInfo`,
`isReduceMotionEnabled` → **0 eşleşme**. Ayrıca `ios.md`'nin **11 pt tabanının altında**
dört yer: `HomeScreen.tsx:885, :986, :1026, :1040` (hepsi 10 pt). Koordinatör kapsam dışında
üç tane daha buldu: `DiscoverWordsScreen.tsx:372`, `StatsScreen.tsx:492` ve `:587`.

**6. Orta öncelik.** `Button.tsx:80` primary gradyanında beyaz metin: `#6C63FF` üzerinde
**4.32:1**, `#9B5CF6` üzerinde **4.00:1** — kalın 16-17 pt, WCAG'in "büyük metin" tanımına
(≥18.66 pt kalın) girmediği için eşik 4.5:1 ve ikisi de **biraz altında**. `ghost` varyantı
4.41:1. Disabled hâlleri düşük ama WCAG devre dışı kontrolleri muaf tutuyor — **ihlal değil**.

**7. Tutarlılık, kasıt belirsiz.** `PremiumScreen.tsx` kendi mor paletini ham hex ile
kuruyor (`#7C3AED`, `#4C1D95`, `#EDE9FE`, `#FCD34D`), ana tema `primary #6C63FF` yerine.
Kontrastları **iyi** (beyaz/`#7C3AED` 5.70:1, `#FCD34D`/`#4C1D95` 7.60:1) ama token'dan
gelmediği için dark modda sabit kalıyor. Ham hex sayımı: SentenceBuilder 51, Home 35,
Premium 23, Flashcard 20, Quiz 8.

**8. Olumlu bulgular, kayda değer.** Ana metin kontrastı mükemmel (light **15.55:1**, dark
**15.36:1**). Dark mode birinci sınıf — ayrı `darkTheme` ve her ekranda
`getTheme(darkMode)`. `SafeAreaView` ve `KeyboardAvoidingView` kullanılıyor
(`SentenceBuilderScreen.tsx:525`). `spacing`/`radius` token'ları tutarlı. Quiz'de A/B/C/D
rozeti (38×38) iyi bir kalıp.

**Statik pilotun kendi dürüst sınırı:** `theme.ts` ve `Button.tsx` tam okundu; `QuizScreen`
kısmen; diğer dört ekran (~4000 satır) grep + ilgili stil satırları. **Ekran ekran eksiksiz
denetim değil.** Hesaplanmayanlar: SentenceBuilder verdict kartı renk çiftleri, Home kart
renkleri, Premium seçili plan durumu. Bakılmayanlar: iPad, yatay yön, klavye, tab bar.

### Skill'in gerçek değeri — dürüst ölçüm

Statik pilot net konuştu: değerin tamamı **`ios.md` + `audit.native.md` +
`mode-operate.md`'de (~18 KB)**. Bulgu 4, 5 ve 9 doğrudan `ios.md`'den geldi; 11 pt tabanı
gibi bir eşik için güvenilir kaynak oldu ve `audit.native.md`'nin "kod seviyesi denetim,
tarayıcı yok" çerçevesi bu görevin tam şekliydi. Operate modu okuması da `CLAUDE.md`'nin
redesign yasağıyla uyumlu çıktı.

**Kalan 35+ dosya bu görevde fazlalıktı.** `critique.md` (28 KB) ve `critique-rubric.md`
(20 KB) ağırlıkla web ve alt-ajan varsayımı taşıdığı için okunmadı. `bolder`, `delight`,
`overdrive` bu proje için geçersiz. Skill'in "`/impeccable polish` ile bitir" baskısı
`CLAUDE.md` nedeniyle **uygulanmadı** — sınırların işe yaradığının kanıtı. Kontrast hesabı
skill'den gelmedi; elle yapıldı (`impeccable detect` benzeri araç kurulmayan `scripts/`
içinde).

### (GÖZLEM) Gerçek cihazda görülenler — kodda bulunamayacak olanlar

Çağrı kanıtı: `mobile-qa` → `Launching skill: impeccable`, `reference/ios.md` referans
alındı. Launcher bir kez "unavailable" yoluna düşüp devam etti. **Crash: `[]` — hiç yok.**

**Tüketilen kullanıcı verisi — beklenenden fazla, açıkça bildiriliyor:**

| Metrik | Önce | Sonra |
|---|---|---|
| Puan (XP) | 281 | **286** (+5) |
| Çalışılan kelime | 35 | **36** (+1) |
| Günlük hedef | 9/10 | **10/10 "tamamlandı"** |
| Seri | 1 | 1 (değişmedi) |
| Zorlandıklarım | 1 | 1 (değişmedi) |

Ders büyüklüğü geçici olarak 5'e çekilip sonra 10'a geri alındı (ekranda doğrulandı).
Quiz'de 1 soru doğru cevaplandı, 2/5'te çıkıldı. **Hiçbir şey silinmedi veya
sıfırlanmadı**, AI kotası harcanmadı, Premium'da hiçbir butona basılmadı. Geri alınamaz
olan kısım +5 XP ve günlük hedefin "tamamlandı"ya geçmesi.

**Bu tüketim aynı zamanda bir bulgu.** Modal "Çıkarsan bu test tamamlanmayacak" diyor, ama
testten erken çıkılmasına rağmen XP ve sayaçlar işlendi. Sebebi `QuizScreen.tsx:155`:
`ADD_XP` cevap başına dispatch ediliyor, quiz tamamlanmasına bağlı değil. Yani kullanıcının
yeni verdiği **Quiz scoring kararı**nın ikinci bir boyutu var: yalnızca retry değil,
**yarıda bırakılan test** de XP bırakıyor. Bu, kararın uygulanacağı görevde birlikte
düşünülmeli.

**Yalnızca ekrana bakarak bulunan, statik incelemenin yakalayamadığı beş şey:**

1. **Emoji "tofu" olarak çiziliyor.** Ana ekrandaki selamlama emoji'si ve profil avatarı
   `?` kutusu olarak render ediliyor. Ayrıca Ayarlar "Made with ?", İstatistik haftalık
   rozet ("? 1 gün") ve Flashcard "Çevirmek için dokun ?" ibaresinde. Simulator'da emoji
   fontu eksik olabilir — **gerçek cihazda ayrıca doğrulanmalı**, simulator artefaktı
   olabilir.
2. **Flashcard kartında köşe artığı.** Yuvarlatılmış kartın arkasında beyaz dikdörtgen köşe
   görünüyor (sol/alt kenarlar); arka yüzün mor gradient'i yuvarlak ama dışında beyaz kare
   var. Ekran görüntüsünde belirgin ve tekrarlanabilir. Büyük olasılıkla
   `overflow: 'hidden'` eksikliği — ama **bu bir hipotez, kod incelenmedi**.
3. **Bayat navigation stack.** Cümle Kur'da sol kenardan geri swipe, "Yine de çık" ile
   terk edilmiş **eski Flashcard oturumuna** götürdü (1/5, çevrilmiş kart) ve "Sadece 5
   kelime kaldı" modalı çıktı. Tek kez tekrarlandı.
4. **Hoparlör butonu kart çevirme hedefiyle yarışıyor.** Kartın ortasına yakın tap
   hoparlöre çarpıp kartı çevirmedi; alt bölgeye tap çevirdi.
5. **Üretimde geliştirici öğesi.** Ayarlar'da "Test Bildirimi — 3 saniye içinde örnek bir
   bildirim gönderir" (`SettingsScreen.tsx:445`, koordinatör doğruladı) ve **hemen altında**
   kırmızı "İlerlemeyi Sıfırla". Yanlış dokunma riski.

**Premium ekranı — "ulaşılamadı", ve nedeni tam olarak açıklandı.** Gözlemci Ana ekran,
Ayarlar (tamamı kaydırıldı), İstatistik, Kelimelerim ve Cümle Kur'da hiçbir Premium girişi
bulamadı. İlk sentezim "üç giriş de gate modalının içinde, yani yalnızca bir kapı
tetiklendiğinde açılıyor" olmuştu. **Bu eksikti.** Gerçek sebep daha basit ve kesin:

Simulator'daki kalıcı duruma bakıldı (`RCTAsyncLocalStorage_V1`):

```
isPremium: true    lessonSize: 10    xp: 286    dailyProgress: 10
```

**Test hesabı premium.** Dolayısıyla her giriş yolu tasarım gereği kapalı:

| Giriş | Koşulu | Premium kullanıcıda |
|---|---|---|
| `HomeScreen.tsx:518` "8, 10, 15 ve 20 — Premium ile aç" bağlantısı | `{!isPremium && …}` | **render edilmiyor** |
| `HomeScreen.tsx:493` kilitli chip'e dokunma | `isLocked = !isPremium && size > FREE_SESSION_CAP` (cap = 5) | hiçbir chip kilitli **değil** |
| `HomeScreen.tsx:237` günlük ders kapısı | `!isPremium && …` | **tetiklenmiyor** |
| `SentenceBuilderScreen.tsx:1033` AI kota kapısı | kota premium'da sınırsız | **tetiklenmiyor** |

Yani premium olmayan bir kullanıcıda Ana ekranda **her zaman görünen** bir Premium girişi
var (kilit ikonlu bağlantı); premium kullanıcıda hiçbiri yok. Bu **doğru ürün davranışı** —
mevcut aboneye upsell gösterilmiyor. Gözlemcinin sonucu hem doğruydu hem de artık
nedeni belgeli.

**Kapatılamayan boşluk, açıkça:** Premium ekranının § 7f'deki statik bulguları (kendi mor
paleti, ham hex, dark modda sabit kalan renkler) **gerçek cihazda doğrulanmadı** ve bu
oturumda doğrulanamaz — görmek için `isPremium`'u değiştirmek veya temiz kurulum gerekir,
ikisi de kullanıcı verisini bozar ve yasaklı. Premium olmayan bir test hesabı olduğunda
bakılmalı.

Yan fayda: `xp: 286` ve `dailyProgress: 10` değerleri gözlem pilotunun bildirdiği veri
tüketimini (XP 281→286, günlük hedef 10/10) **bağımsız olarak doğruluyor**.

**HIG kontrol listesi, gözlenen durum:**

| Madde | Sonuç |
|---|---|
| Safe area | **Geçti** (görsel): çentik/Dynamic Island altında kontrol yok, home indicator tab bar'la çakışmıyor |
| Tab bar 2–5 bölüm | **Geçti**: 5 sekme (Öğren, Cümle Kur, Kelimelerim, İstatistik, Ayarlar), aktif sekme tint + çizgi |
| Edge-swipe geri | **Karışık**: Flashcard'da yanıt yok (tam ekran akış, tasarım gereği), Cümle Kur'da çalıştı ama bayat ekrana götürdü |
| 44×44 pt | **Ölçülmedi.** Chip'ler (~38 pt), Quiz X ikonu (~20 pt), çöp ikonu şüpheli → § 7f'nin ölçülen değerleri bu şüpheyi doğruluyor |
| Dynamic Type | **Test edilmedi** |
| Dark Mode | **Test edilmedi** |
| Large title | Bölümler arası **tutarsız**: Ana/Ayarlar/İstatistik gradient header, Kelimelerim beyaz + büyük başlık |

**Ulaşılamayanlar, açıkça:** Sentence Builder'ın girdi/klavye/analiz/verdict/XP akışı (AI
kotası harcanmaması için bilerek denenmedi), Quiz doğru/yanlış geri bildirim anı (bir
sonraki kareye geçmiş), yanlış cevap davranışı (veri tüketmemek için), Premium ekranı, Dark
Mode, Dynamic Type, swipe hareketi, iPad ve yatay yön.

### İki pilotun birbirini doğruladığı ve ayrıştığı yerler

- **Doğrulama:** § 7f'nin ölçtüğü 40×40 ve 38×38 dokunma alanları, gözlemcinin "X ve çöp
  ikonları şüpheli" izlenimiyle örtüşüyor. Statik taraf sayıyı, gözlem tarafı hissi verdi.
- **Doğrulama:** § 7f'nin hesapladığı düşük `textTertiary` kontrastı, gözlemcinin
  "İstatistik gün etiketleri küçük ve açık gri, kontrast düşük görünüyor" notuyla aynı yere
  çıkıyor.
- **Ayrışma, ve bu kıymetli:** gözlemcinin bulduğu beş şeyin **hiçbiri** statik incelemeden
  çıkmazdı (tofu emoji, köşe artığı, bayat stack, hedef çakışması, dev öğesi). Tersine,
  statik incelemenin hesapladığı on kontrast oranı cihazda gözle ölçülemezdi. **İki kanal
  birbirinin yerine geçmiyor** — görev bunların ayrı raporlanmasını istemekle doğru
  yapmış.

### Skill'in gerçek cihazda değeri — gözlemcinin dürüst ifadesi

Yararlı olan tek kısım **`reference/ios.md`** oldu: ekranda neye bakılacağını yapılandıran
bir kontrol listesi. `SKILL.md`'nin gövdesi büyük ölçüde işlemedi — `context`, `shot`,
`live` hepsi launcher'a ve tarayıcıya dayanıyor. "Launcher unavailable" yolu sorunsuz
çalıştı ama **ek değer üretmedi**. Bulguların çoğu skill'den değil, doğrudan ekrana
bakmaktan çıktı. Ayrıca `PRODUCT.md`/`DESIGN.md` olmadığı için tasarım niyeti bağlamı yoktu;
estetik yargılar marka niyeti bilinmeden yapıldı.

## 7d. Phase 3 pilot bulguları (2026-11-28)

Üç Superpowers skill'i gerçek, sınırlandırılmış WordSwipe görevleri üzerinde çağrıldı.
**Hiçbir uygulama kodu ve hiçbir test dosyası değiştirilmedi.**

### Pilot 1 — `systematic-debugging`: Flashcard AsyncStorage bulgusunun kök nedeni

Çağrı kanıtı: `app-developer` → `Skill(skill="systematic-debugging")` →
`Launching skill: systematic-debugging`. `find-polluter.sh` çalıştırılmadı (sınır gereği).

**SONUÇ: Phase 2'nin B1 bulgusu DÜZELTİLDİ. Kod doğru, ama yol ÖLÜ.**

Phase 2'de B1 "tek *latent defect* adayı" olarak sıralanmıştı. Pilot, Phase 2'nin açıkça
kapatamadığı soruyu kapattı: `state.sessionWords` boş kalan bir navigasyon yolu var mı?
**Yok.** Koordinatör bağımsız doğruladı:

| Flashcard'a giriş | Dispatch öncesi koruma |
|---|---|
| `HomeScreen.tsx:260` | `HomeScreen.tsx:245` → `if (words.length === 0) return;` |
| `DifficultWordsScreen.tsx:218` | `if (displayWords.length === 0) return;` |
| `ResultsScreen.tsx:132` (retry) | Results yalnızca Quiz'den sonra erişilebilir |
| `ResultsScreen.tsx:141` (retry wrong) | `if (wrongWords.length === 0) return;` |
| Quiz → `goBack` | `sessionWords`'ü temizleyen hiçbir şey yok |

Ek doğrulamalar: `sessionWords: []` **yalnızca** `AppContext.tsx:219`'da (initialState),
hiçbir dispatch'te yok. `initialRouteName` → `Main` veya `LevelSelection`, asla `Flashcard`.
`FlashcardScreen.tsx:499` boş durum ekranı render ediyor — yani fallback **savunma amaçlı**.

`git log -S"getDailyWords()"` fallback'in ilk commit'ten (`91920b9`) geldiğini gösteriyor:
regresyon değil.

**Örüntü analizi, Phase 2'nin kaçırdığı şeyi buldu:** `HomeScreen.tsx:176` de
`getDailyWords()`'ü render gövdesinde çağırıyor — ama sonucu bir effect bağımlılık dizisine
koymuyor, yalnızca sayaç ve dispatch yükü olarak kullanıyor. Fark bu. Depo kendi doğru
örüntüsünü zaten içeriyor: türet → state'e yaz → effect'ler saklanan referansa baksın.

**Pratik sonuç: B1 öncelik sırasından düşürülmeli.** Mekanizma gerçek ve gelecekte biri
dispatch etmeden Flashcard'a giderse canlanır; bugün sıfır etkili.

### Pilot 2 — `test-driven-development`: Quiz XP / seri regresyon testi tasarımı

> **Uygulandı (Sprint 7).** Bu plan aynen izlendi: `computeAnswerXp` önce mevcut davranışın
> birebir çıkarımı olarak yazıldı, `scripts/quiz-test.ts` P1–P4 ona karşı **6 başarısız**
> verdi, Policy A ile yeşile döndü. Aşağıda adı geçen erişilebilirlik açıkları (kapatma
> düğmesi, isimsiz skor sayaçları, etiketsiz seçenekler) da `QuizScreen`'de kapatıldı.
> Aşağıdaki metin tasarım anının kaydıdır.

Çağrı kanıtı: `test-engineer` → `Skill(skill="test-driven-development")` →
`Launching skill: test-driven-development`. Test dosyası yazılmadı, bağımlılık eklenmedi.

**SONUÇ: Phase 2'nin seri (streak) ifadesi DÜZELTİLDİ.**

Phase 2 şöyle demişti: *"retry yolu seriyi de ilerletiyor ve her-üçüncü-doğru bonusunu
kazanabiliyor."* Bu **yanlış biçimde ifade edilmiş**. Koordinatör dosyadan doğruladı:
`QuizScreen.tsx:184` → `setStreak(0)` **her yanlış dokunuşta koşulsuz** çalışıyor (satır
186'daki `if (isFirstAttempt)`'ten önce). Yani retry anında `streak === 0`,
`newStreak === 1`, `1 % 3 !== 0` → **o cevapta bonus yok**.

Gerçek sızıntı **dolaylı**: retry seriyi 1'e taşıyor, böylece sonraki iki ilk-deneme-doğru
3'e ulaşıp bonusu **bir soru erken** kazanıyor. "Retry cevabında bonus" diye yazılmış bir
test **yanlış gerekçeyle geçerdi** — tam olarak TDD skill'inin "doğru sebeple başarısız
olduğunu gör" kuralının yakaladığı tuzak.

**Seam problemi (asıl teslimat):** `handleSelect` bir React closure'ı; `streak`,
`streakBonusEnabled`, `wrongIndices` component state'inden okunuyor ve XP aritmetiği
haptics/ses/animasyon/dispatch ile iç içe. Dosya `react-native` import ediyor, `handleSelect`
export edilmiyor → **bugün `tsx` ile unit test edilemez.** Formülleri teste kopyalamak
üretim değişikliğinde asla başarısız olamayacak bir test üretir; yazılmamalı.

**Öneri — yalnızca öneri, onay bekler, yapılmadı:** `src/utils/quizScoring.ts` (react-native
import'suz), `computeAnswerXp({ isFirstAttempt, streak, streakBonusEnabled })` →
`{ baseXp, bonusXp, newStreak }`. `quizGenerator.ts`'in zaten kanıtlanmış örüntüsü.

**Kırmızı-yeşil planı bu depoda:** tek test dosyası izole koşulamıyor, dolayısıyla kırmızı
"süit N geçer/0 başarısızdan N geçer + yeni case'ler başarısıza" biçiminde görünür. Yazım
hatasını davranış hatasından ayırma ölçütü: yazım/import hatası hiçbir `test()` sonucu
basılmadan `tsx` çözümleme hatası verir ya da **baseline case'leri de** düşürür; davranışsal
kırmızıda baseline'lar geçer ve hata mesajı değer adlandırır.

**Bloke eden ürün kararı — ajan seçmedi, seçmemeli:**

| Okuma | Retry `baseXp` | Retry `newStreak` |
|---|---|---|
| A: retry'de XP yok | 0 | 0 |
| B: azaltılmış XP | belirsiz (1? 2? 2.5?) | belirsiz |
| C: base XP kalır, seri/bonus yok | 5 | 0 |

Okuma C'de testin XP kısmı bugün **başarısız olmaz**; yalnızca seri kısmı olur. Kullanıcı
2026-11-28'de bu davranışı şimdilik değiştirmeme kararı verdi; tasarım gelecek görev için.

### Pilot 3 — `verification-before-completion`: Phase 1–3 teslimat kanıtı

Koordinatör skill'i çağırdı (`Launching skill: verification-before-completion`) ve Gate
Function'ı kendi iddialarına uyguladı: iddia → komut → çıktı → ancak sonra beyan. 36 kontrol,
hepsi gerçek komut; script: oturum scratchpad'inde.

| Grup | Kontrol | Sonuç |
|---|---|---|
| C1 | 6 skill'in SKILL.md + SOURCE.md + LICENSE'ı | 6/6 |
| C2 | Sabitlenmiş upstream'e byte-özdeşlik | 31/31 + 5/5 + 9/9 + 3/3 LICENSE |
| C3 | 7 Phase 2–3 commit'inin varlığı | 7/7 |
| C4 | Kapsam: korunan yollarda 0 dosya; ağaç temiz | 2/2 |
| C5 | `enabledPlugins`, binary 5.2.0, pin, gitignore, tracked | 5/5 |
| C6 | Node v22.15.0 < 22.22.2 → 5.2.0 pin'i gerekçeli | 1/1 |
| C7 | 4 ajan referansı; `code-security-reviewer`'da `Skill` yok; **hiçbir `tools:` satırı değişmemiş** | 6/6 |
| C8 | Beş regresyon kapısı, taze koşu | 5/5 |

**36 geçti, 0 başarısız.** C7'nin son satırı özellikle değerli: integration commit'inde
hiçbir `tools:`/`disallowedTools:` satırının değişmediğini `git diff` ile kanıtlıyor — bu
depoda o alanı düzenlemenin bir ajanı sessizce bozduğu ölçülmüştü.

### Üç skill'in dürüst değerlendirmesi

Her iki pilot ajanı da süreç değerini **"orta"** olarak bildirdi ve gerekçelerini verdi:

- **Gerçekten işe yarayan:** faz kapıları her iki pilotta da **Phase 2'nin bir iddiasını
  çürüttü**. Skill'ler olmadan ikisi de muhtemelen onaylanıp geçilirdi. İki düzeltme bu
  turun en somut çıktısı.
- **Fazlalık:** `systematic-debugging`'in Phase 1.4 (instrumentation) ve Phase 3 ("minimal
  değişiklikle test et") adımlarının salt okunur bir denetimde karşılığı yok; skill'in
  yaklaşık yarısı uygulanmadı. CI/codesign örneği alakasızdı.
- **Eksik olduğu yer:** TDD skill'inin "When Stuck" tablosunda *"gerçek kod import
  edilemiyor ve düzeltme onay kapısına tabi"* dalı yok — orası `codebase-design`'ın alanı.
  Skill ayrıca "tasarım-yalnızca, davranış kararsız" kipi tanımıyor; baskısı ajanı okumayı
  tahmin etmeye itebilirdi. Pilot direndi ve üç okumayı da raporladı.
- **Çeviri gerektirmeyen tek bölüm:** TDD'nin *"other tests"* paragrafı bu deponun beş kapı
  disiplinine birebir uyuyor.

## 7g. Phase 5 — token profili, ölçülmüş (2026-11-29)

Bu bölümün tamamı bu depodaki **gerçek oturum kayıtlarından** hesaplandı
(`~/.claude/projects/-Users-vtn-Projects-wordswipe/*.jsonl`), tahminden değil. Tahmin olan
her satır **(TAHMİN)** ile işaretli. Karakter→token çevrimi `/3.9` ile yapıldı ve bu bir
yaklaşımdır; karakter sayıları ölçüm, token sayıları o çevrimin sonucudur.

### Oturum 5db5bfb7 (Phase 2–4) — ana oturum

| Ölçüm | Değer |
|---|---|
| İstek sayısı | 614 |
| cache_read toplam | **178,5 M** |
| cache_write toplam | 4,00 M |
| output toplam | 769 K |
| taze input toplam | 1.122 (önemsiz) |
| cache_read ortalama/istek | 304.490 |
| bağlam tepe noktası | 541.086 (istek #481) |
| compaction sonrası | 76.203 (istek #541) |

Maliyet modeli buradan çıkıyor: fatura taze input'ta değil, **her istekte yeniden okunan
bağlamda**. `cache_read = bağlam × istek sayısı`. Tek bir kalıcı ek, kalan her isteği
pahalılaştırıyor.

### Statik taban — `api-request-shape` kayıtlarından

Claude Code sistem promptunu ve araç şemalarını oturum kaydına yazıyor, yani bunlar
**ölçülebilir**:

| Bileşen | Karakter | ~Token |
|---|---|---|
| Sistem promptu metni (3 blok) | 15.453 | ~4.0 K |
| Araç şemaları (32 araç, son kayıt) | **132.275** | **~33,9 K** |
| Toplam statik | 147.728 | ~37,9 K |

İstek #1'de ölçülen gerçek taban: **48.578 token**, 14 araç ve 56.121 karakterlik şema ile.

### Araç şeması kayması — tamamı kendi kendine açılmış bir yara

| Zaman | Araç | Şema karakteri | Eklenen |
|---|---|---|---|
| 11-28 00:10 | 14 | 56.121 | (taban) |
| 11-28 10:59 | 15 | 62.477 | SendMessage |
| 11-28 11:56 | 25 | 101.103 | DesignSync, Monitor, SendToProject, ExitWorktree, EnterPlanMode… |
| 11-28 11:56 | 29 | 126.094 | ArtifactComments, ArtifactData, ExitPlanMode, getDiagnostics |
| 11-29 00:08 | 32 | **132.275** | McpTaskCheck, RemoteTrigger, mobile_open_url |

**56.121 → 132.275 karakter = +19,5 K token/istek**, ve bu kalıcı. Tek bir sebebi var:
anahtar kelimeli `ToolSearch` çağrıları. 11-28 11:56'daki tek çağrı bir defada 10 araç
yükledi (~9,9 K token). Phase 5'te aynı hata tekrarlandı: bir `ToolSearch` daha 6.181
karakter ekledi. Yüklenen araçların çoğu hiç çağrılmadı.

Kural: `ToolSearch` yalnızca `select:<ad>` biçiminde kullanılır. Anahtar kelime aramasının
`max_results` değeri bağlamı kalıcı olarak büyütür.

### Bağlam neyden oluşuyor — 541 K tepe noktasında

| Dilim | Ölçüm | Pay |
|---|---|---|
| Asistan metni + düşünme | output_tokens 769 K (faturalanan) | en büyük |
| tool_result (komut çıktısı) | 296 blok, 0,32 M karakter ≈ **82 K token** | **~15 %** |
| Kullanıcı kayıtları + enjeksiyonlar | 0,48 M karakter ≈ 124 K token | ~23 % |
| Statik taban | ~38 K token | ~7 % |

**Bu tablo Phase 5'in en önemli tek sonucu.** RTK, Headroom ve Caveman'in tamamı komut
çıktısını sıkıştırıyor — yani bu projede **%15'lik dilimi** hedefliyorlar. Harness zaten
30.000 karakterden büyük çıktıyı dosyaya taşıyor (296 sonuçtan yalnızca 2'si kesildi,
`tool-results/` 2,1 MB / 24 dosya), yani sıkıştırılacak alan ölçülmüş olarak dardır.

### Alt-ajanlar — istek sayısının yarısı, cache_read'in yedide biri

15 alt-ajan transkripti (`subagents/*.jsonl`):

| Ölçüm | Ana oturum | Alt-ajanlar |
|---|---|---|
| İstek | 614 (%54) | **530 (%46)** |
| cache_read | 178,5 M (%86) | **29,4 M (%14)** |
| cache_write | 4,00 M | 4,56 M |
| output | 769 K | **677 K (%47)** |

Model dağılımı ölçüldü: **8 ajan Opus 5**, 5 ajan Sonnet 5.5, 2 ajan Haiku 5.5. Beş proje
ajanı da `model: inherit` taşıdığı ve ana oturum Opus 5 olduğu için ağır işler Opus'ta
koştu. En pahalı 4 ajan tek başına 19,6 M cache_read tüketti — alt-ajan toplamının **%67'si**.
Karşılaştırma: Sonnet'teki bir ajan 72 istekte 4,7 M ile Opus'taki 74 istek / 5,6 M'ye yakın
iş hacmi üretti.

### Kurulumsuz kaldıraçlar — resmî ayar şemasından

Kaynak: `claude-code-settings.schema.json` (uzantıyla gelen resmî şema, 185 anahtar).
**Hiçbiri bu aşamada uygulanmadı.**

| Ayar | Ölçülmüş etki | Not |
|---|---|---|
| `enableArtifact: false` | **−47.757 karakter ≈ −12,2 K token/istek** | Artifact 26.683 + ArtifactData 12.639 + ArtifactComments 8.435. Şema: *"project and local settings can only turn it off"* → `.claude/settings.json`'a yazılabilir, commit edilebilir. WordSwipe 614 istekte sıfır artifact yayınladı. |
| `ToolSearch` disiplini | ölçülen +19,5 K/istek kaymasını önler | Ayar değil, `CLAUDE.md` kuralı. Maliyeti sıfır. |
| `autoCompactWindow` | **(TAHMİN)** ~%40–50 cache_read | Ortalama 304 K'yı ~200 K'ya indirmek 178 M'yi kabaca yarıya çeker. Ölçüm değil, aritmetik çıkarım. |
| `bashOutputMaxChars: 8000` | tavan 82 K token | RTK/Caveman'in **yerleşik** eşdeğeri. Varsayılan 30.000, sınır 4.000–128.000. |
| `skillOverrides: {"<ad>": "off"\|"name-only"}` | `skillListingBudgetFraction` ile sınırlı | Liste bağlam penceresinin %1'i ile tavanlı (1 M pencerede ~10.000 karakter ≈ 2,5 K token). Yani skill silmenin tasarrufu bu tavanla **sınırlıdır** — 15 skill kaldırmak 15 açıklamanın tamamını geri vermez. |
| `syncClaudeAiPlugins: false` | **zaten uygulandı, artık doğrulandı** | Aşağıya bak. |

### Superpowers devre dışı — Phase 4'ün açık bıraktığı boşluk kapandı

Phase 4 bunu "yazıldı, doğrulanmadı" diye bıraktı. Phase 5'te taze bir oturumla ölçüldü
(`claude -p --model haiku`, proje dizininden):

```
Line 1: NONE          <- "superpowers:" önekli hiçbir skill yok
Line 2: YES           <- öneksiz proje kopyası test-driven-development yerinde
```

Yani `.claude/settings.local.json`'daki `syncClaudeAiPlugins: false` **yeni oturumlarda
çalışıyor**. Resmî şema da aynısını söylüyor: *".claude/settings.local.json veya --settings
içinde: indirmeler durur ve synced plugin'ler yalnızca o workspace için gizlenir (hiçbir şey
taşınmaz)"* — Phase 4'ün ölçümüyle birebir aynı.

Senkronize plugin diskte duruyor ve yeri bulundu:
`~/.claude/plugins/synced/965d676d…/6ba53849…` (15 skill, 604 K; `data/superpowers-synced`
boş bir veri dizini, plugin'in kendisi değil). Kaldırılan gerçek yük:

- `hooks/hooks.json` → `SessionStart`, matcher `startup|clear|compact`, `async: false`.
  Yani **her compaction'da yeniden** ateşliyordu ve `using-superpowers/SKILL.md`'nin
  3.192 karakterini (~820 token) enjekte ediyordu.
- 15 skill açıklaması (2.319 karakter) — ama yukarıdaki liste tavanı yüzünden bunun
  tamamı tasarruf değildir.

### LSP aracı — doğrulandı, ama bir eksik raporlama riski taşıyor

Phase 4'ün ikinci boşluğu da kapandı. Shim PATH'iyle taze oturum:

```bash
PATH="$PWD/.claude/lsp-runtime/bin:$PATH" claude
```

Probe sonucu: **`LSP_TOOL_PRESENT`**, gerçek çağrılar yanıtlandı. Phase 3'ün LSP/stdio
testi değil, Claude Code'un **`LSP` aracı** üzerinden.

**Ama bulunan yeni risk, sonucun kendisinden önemli.** Aynı probe'da:

| Sorgu | Sonuç |
|---|---|
| `generateQuiz` go-to-definition (`QuizScreen.tsx:77`) | `QuizScreen.tsx:18` — **import satırı**, bildirim değil |
| `generateQuiz` find-references (`quizGenerator.ts:21`) | **3** |
| `grep -rn generateQuiz src scripts` | **16** (3 dosya) |
| Phase 3 ham stdio testi | 14 |

LSP aracı `scripts/quiz-test.ts`'i **tamamen atladı** — oradaki 13 kullanımın hiçbirini
görmedi. Sebep: sunucu dosyaları tembel açıyor, `tsconfig.json` yalnızca
`expo/tsconfig.base`'i genişletiyor ve `scripts/` hiç yüklenmedi.

Bu, `find-polluter.sh` ve `impeccable detect` ile **aynı yanlış-temiz sınıfı**: boş/eksik
sonuç "temiz" diye okunuyor. Somut zarar: `generateQuiz` imzasını değiştiren biri LSP'nin
"3 referans, hepsi `src/`'de" cevabına güvenirse `scripts/quiz-test.ts`'i kırar, yani
**quiz regresyon kapısını** bozar. Kural: LSP referans sayıları `grep` ile çapraz
doğrulanmadan tamamlanmış sayılmaz.

Ayrıca: `LSP` aracı **bu VS Code oturumunda yok** ve olamaz — uzantı, terminalde yapılan
PATH değişikliğini miras almıyor (bu oturumda ölçüldü: `command -v
typescript-language-server` → bulunamadı). VS Code içindeki yerel eşdeğer
`mcp__claude-vscode__getDiagnostics`.

### Ajan bazında `model` + `effort` — çalışma zamanında doğrulandı

Şema dizesi: *"Reasoning effort level for this agent. Either a named level or an integer"*.
Dizeyle yetinmedik; `--agents` ile `{"model":"haiku","effort":"low"}` taşıyan bir tanım
başlatıldı ve kabul edildi (`SPAWN_OK` + `PROBE_OK`). **Doğrulanan şey yapılandırmanın
kabul edilmesidir**; effort'un davranışı gerçekten değiştirdiği ölçülmedi.

Kullanıcı tarafı ayarlar (bizim yazmadığımız, `~/.claude/settings.json`): `model: sonnet`,
`effortLevel: xhigh`, `modelSettings` → opus `high`, sonnet `medium`. Yani per-model effort
**zaten kullanımda**.

### Yükseltme mekanizması — yeni bir şey kurmaya gerek yok

`Agent` aracı çağrı başına `model` ve `effort` parametrelerini zaten alıyor ve bunlar
frontmatter'ı **geçersiz kılıyor** (`subagent_type: "fork"` hariç). Doğru kurgu:

1. Frontmatter ucuz varsayılanı koyar (`model: sonnet`).
2. Koordinatör zor görevde çağrı başına yükseltir (`model: "opus"` / `"fable"`).

Tek pürüz: `Agent` aracının kendi tanımı `effort`'u *"yalnızca kullanıcı, `CLAUDE.md` veya
bir skill açıkça istediğinde"* kullanmayı emrediyor. Dolayısıyla yükseltme ölçütü
**`CLAUDE.md`'de yazılı olmak zorundadır**, yoksa koordinatörün kendi takdiriyle effort
yükseltmesi kural ihlalidir.

### Altı aracın sınıflandırması

Hiçbiri kurulmadı. Değerlendirme README'lerden okundu; **tüm tasarruf sayıları araçların
kendi iddialarıdır**, ölçüm değildir.

**Kurulması önerilen: hiçbiri.** Gerekçe ölçüme dayanıyor: altısının beşi komut
çıktısı/bağlam sıkıştırmasına odaklı, bu da bu projede bağlamın **%15'i**, ve yerleşik
`bashOutputMaxChars` aynı işi sıfır kurulumla yapıyor. Ölçülen asıl kalemler (araç şemaları
%70 taban, bağlam büyümesi) hiçbirinin hedefinde değil.

| Araç | Sınıf | Belirleyici gerekçe |
|---|---|---|
| **RTK** | Pilot (yalnızca ölçüm, kurulum yok) | Mekanizması yerleşik olmayan tek araç: komut başına filtre, "en az %20 kesmeyen filtre yayınlanmaz" kuralı, telemetri **varsayılan kapalı**. Ama kurulumu `brew` / `curl \| sh` → **indirilmiş binary + global kurulum + yeni hook**, üçü de onay kapısında ve görev metninde yasaklı. Opsiyonel `rtk-proxy` BUSL-1.1 ve içerik modele gidiyor. |
| **Headroom** | Riskli | Çalışma biçimi **yerel proxy** (`headroom wrap claude`) + **yeni MCP sunucusu**. Görev metni: *"API proxy veya OmniRoute kurma."* Ayrıca anonim beacon **varsayılan açık**. Doğrudan diskalifiye. |
| **Claude Mem** | Riskli | 9 Claude Code hook'u + MCP sunucusu + **ikinci bir LLM gözlemci**; barındırılan seçenek tarayıcıdan giriş ve **ödeme yöntemi** istiyor (*"gerçek ödeme veya ücretli servis aktivasyonu"* onay kapısı). Analitik varsayılan açık, Bun ve uv otomatik kuruluyor. README'de kripto token tanıtımı var. Ayrıca depoda Auto Memory **zaten var**. |
| **Caveman** | Riskli | Auto, Caveman Cloud'a **`CLAUDE.md` ve memory dosyalarını** gönderiyor; cloud modele yönlenen istek sistem promptu ve kodla birlikte geçiyor. Telemetri varsayılan açık. Kurulum `curl \| bash` / `irm \| iex`. Kendi maliyetini kabul ediyor: say-less kuralları **~1.160 token/oturum**. |
| **Task Observer** | Gereksiz (bu aşama için) | Token aracı değil, skill iyileştirme aracı — README hiçbir tasarruf iddia etmiyor. Kendi maliyetini söylüyor: `SKILL.md` **~10.000 token**, artı `CLAUDE.md`'ye 31 satır, artı oturum başı ~5 KB tarama. Token fazı için **net negatif**. Yine de temiz: yerel dosyalar, normal çalışmada ağ yok, CC BY 4.0. |
| **"Claude Code Setup"** | Mevcut değil | Bu adda kanonik bir araç bulunamadı; arama alakasız üçüncü taraf projeler döndürdü. Onların ortak tavsiyesi (CLAUDE.md boyutu, MCP araç şemaları) bu bölümün ölçümleriyle **aynı yöne** işaret ediyor. |

**RTK vs Headroom örtüşmesi:** ikisi de araç/komut çıktısını modele girmeden sıkıştırıyor,
ikisi de yerel proxy modu ve tasarruf panosu sunuyor, ikisi de tam çıktıyı geri
getirebiliyor. Yalnızca RTK: paylaşılabilir pipeline dosyaları, hook tabanlı komut yazımı
(MCP değil), telemetri kapalı. Yalnızca Headroom: MCP sunucusu, Python/TS kütüphanesi,
AST tabanlı kod sıkıştırma, konuşma geçmişi sıkıştırma, `CLAUDE.md`'ye yazan `headroom
learn`, yayınlanmış doğruluk değerlendirmeleri. **Bu depo için ikisi de aynı kapıda
takılıyor**, biri proxy diğeri binary.

Not: alt-ajan bu depoların yıldız sayılarını 81 K–123 K aralığında bildirdi. Bu sayılar bu
ölçekteki projeler için inandırıcı değil, muhtemelen sayfadan yanlış okunmuş; **hiçbir
karar bunlara dayandırılmadı**.

### Phase 5'te hiçbir şey uygulanmadı

Kurulan araç yok, değiştirilen ayar yok, düzenlenen ajan tanımı yok, `src/` dokunulmadı,
`main`'e merge yok. Bu bölüm ölçüm ve plandır.

İki yan gözlem, bilgi olsun diye:
- `~/.claude/settings.json` 2026-11-29 02:52'de değişti (Phase 4'te 11-28 02:54'tü).
  İçeriği model/effort/tema ayarları; `enabledPlugins`, `hooks`, `syncClaudeAiPlugins`
  **yok**. Kullanıcı tarafı bir değişiklik, bizim yazdığımız bir şey değil.
- `.claude/settings.local.json` Phase 5 sırasında `disabledMcpjsonServers: ["mobile-mcp"]`
  içeriyordu; Phase 4'te yoktu. Bu ayar `mobile-qa`'nın tek aracını kapatıyordu.
  **Phase 6'da kaldırıldı ve bağlantı doğrulandı — § 7h'ye bak.** Bu paragraf Phase 5'in o
  anki durumunu kaydeder; güncel durum § 7h'dedir.

## 7h. Phase 6 — yerleşik optimizasyonlar, uygulandı ve ölçüldü (2026-11-29)

Phase 5 ölçtü, Phase 6 uyguladı. Üçüncü taraf araç kurulmadı. Her sayı taze headless
oturumlardan ve gerçek alt-ajan transkriptlerinden geliyor; aritmetik çıkarım olanlar
**(ÇIKARIM)** ile işaretli.

### Uygulanan proje ayarları

`.claude/settings.json`'a **birleştirilerek** eklendi (mevcut `enabledPlugins` korundu,
dosya üzerine yazılmadı):

```json
{ "enableArtifact": false, "autoCompactWindow": 200000, "bashOutputMaxChars": 8000 }
```

Kapsam ve geçerlilik, uzantıyla gelen resmî şemaya (`claude-code-settings.schema.json`)
karşı doğrulandı:

| Ayar | Şema tipi | Değer geçerli mi | Kapsam notu |
|---|---|---|---|
| `enableArtifact` | boolean | ✔ | *"project and local settings can only turn it off"* → proje ayarında kapatmak **desteklenen** yol |
| `autoCompactWindow` | integer | ✔ (taban 100.000) | `modelSettings.<model>.autoCompactWindow` üst düzeyi **aynı dosya içinde** geçersiz kılar — kullanıcı ayarlarında böyle bir anahtar **yok**, yani çakışma yok |
| `bashOutputMaxChars` | integer | ✔ (sınır 4.000–128.000) | Ayarlandığında `BASH_MAX_OUTPUT_LENGTH`'i de **değiştirir** |

Geçersiz kılma kontrolü: `BASH_MAX_OUTPUT_LENGTH` **ayarlı değil**, compaction ile ilgili
hiçbir `CLAUDE_CODE_*` ortam değişkeni **ayarlı değil**, managed-settings dosyası **yok**.

`skillOverrides` ve Auto Memory yapılandırmasına dokunulmadı.

### `enableArtifact: false` — izole edilmiş ölçüm

Üç taze headless oturum, aynı prompt, yalnızca `--setting-sources` farklı:

| Oturum | Kaynaklar | Araç | Araç şeması | Sistem promptu | shape toplamı |
|---|---|---|---|---|---|
| A | user+project+local | 12 | 25.115 | 10.720 | 35.835 karakter |
| C | user+local (proje dışarıda) | 13 | 53.768 | 11.687 | 65.455 karakter |

Araç listesinin farkı **tam olarak tek araç**: `Artifact`. Sistem promptunun farkı tam
olarak onun talimat bloğu (967 karakter). Dolayısıyla doğrudan atfedilebilir:

> **−29.620 karakter ≈ −7.594 token, her istekte.**

**Toplam bağlam karşılaştırması bilerek rapor edilmiyor, çünkü geçersiz.** A'nın ilk istek
bağlamı C'den 5.755 token **daha büyük** çıktı. Sebep bulundu: `--setting-sources`'tan
`project` çıkarmak **proje skill'lerinin kaydını da düşürüyor**. `api-request-blob.message`
A'da 41.964, C'de 2.791 karakter — aradaki 39.173 karakter skill listesi ve proje kapsamlı
enjeksiyonlar. İki değişken birlikte oynadığı için o fark `enableArtifact`'e atfedilemez.
Ayrıca ilk istekteki cache_creation / cache_read dağılımı prefix paylaşımına göre
oynuyor (A: 30.279/9.444, C: 12.237/21.734), yani tek isteklik "floor" sayısı gürültülü.

Yan ürün ölçüm: **proje skill listesi ve proje enjeksiyonları ~39.173 karakter
(~10.044 token)**, yani `Artifact` tasarrufundan büyük. `skillListingBudgetFraction`'ın
belgelenen %1 tavanıyla uyuşmuyor; bu bir sonuç değil, **bakılması gereken bir işaret**.
Kullanıcı `skillOverrides`'a dokunmayı yasakladığı için burada yalnızca kayda geçti.

### `bashOutputMaxChars: 8000` — düşük etki, kanıt kaybı yok

Davranış taze oturumda doğrulandı: `seq 1 4000` (18.893 karakter) satır içi **~2 KB
önizlemeye** indi ve tamamı dosyaya yazıldı. Dosya kontrol edildi: **4000/4000 satır,
ilk `1`, son `4000`** — eksiksiz. Yani kısaltma kanıt kaybı değil, bir `Read` uzaklığı.

Dikkat: eşik aşıldığında satır içi kalan kısım 8.000 değil **~2 KB**'dir. Yani 8–30 KB
arası çıktılar artık tek bakışta görünmüyor.

Gerçek iş yükü üzerinde etkisi ölçüldü (Phase 2–4 oturumunun 349 tool result'ı):

| | |
|---|---|
| medyan | 387 karakter |
| p90 | 2.542 |
| p99 | 12.317 |
| maks | 15.937 |
| **> 8.000 karakter** | **6 sonuç (%1,7)** |
| > 30.000 karakter (eski varsayılan) | **0 sonuç** |

Yani eski varsayılan hiçbir şeyi kısaltmıyordu, yeni değer sonuçların %1,7'sine dokunuyor.
Satır içinden düşen toplam ~59.928 karakter (~15.400 token) ve bu **oturum başına bir
kez**, istek başına değil. Küçük kazanç, küçük risk, tam geri alınabilir.

Etkilenen 6 sonuç tam olarak test süiti / inceleme dökümü sınıfındadır; bu yüzden kural:
**güvenlik veya test incelemesinde kesilmiş bir çıktı gördüysen dosyayı `Read` ile aç.**
Önizlemeye dayanarak "temiz" deme.

### `autoCompactWindow: 200000` — tek gerçek kalite riski

Gözlem (Phase 2–4 oturumu): taban 48.578, tepe 602.647, **1 gerçek compaction**
(istek #540, 602.647 → 76.203). Net büyüme ~860 token/istek.

**(ÇIKARIM)** aynı iş yükü farklı pencerelerde:

| Pencere | Compaction arası | 705 istekte compaction | Ortalama bağlam | Ölçülen 283.961'e karşı |
|---|---|---|---|---|
| 200.000 | ~176 istek | ~4,0 | ~124.289 | **−56 %** |
| 300.000 | ~292 istek | ~2,4 | ~174.289 | −39 % |
| 400.000 | ~409 istek | ~1,7 | ~224.289 | −21 % |

Bu bir cache_read çıkarımıdır, **abonelik kotası tasarrufu değildir**.

**Kalite tarafı dürüstçe:** compaction kayıplı bir yeniden yazımdır. Bu depoda kanıtı var —
#540'taki compaction'dan sonraki özet, ayrıntı gerektiğinde *"read the full transcript"*
demek zorunda kaldı. 200.000 bunu **4 katına** çıkarır.

Öneri: 200.000 onaylanmış pilot olarak uygulandı. Bilgi kaybı veya yeniden araştırma
görülürse **300.000**'e çıkarın: marjinal tasarruf 56 %'dan 39 %'a düşer (17 puan), ama
compaction sayısı 4,0'dan 2,4'e iner. Quality First kuralı bu takası 300.000 yönünde
çözer.

### Ajan model/effort — ÖNCE BAŞARISIZ GÖRÜNDÜ, kök neden bulundu

Kalıcı frontmatter (kullanıcı onayıyla): `app-developer` sonnet/high, `test-engineer`
sonnet/medium, `ios-build-engineer` sonnet/high, `mobile-qa` sonnet/medium,
`code-security-reviewer` opus/high. `tools` / `disallowedTools` satırlarına
**dokunulmadı** (betikte assert ile korundu).

İlk doğrulama **başarısız oldu** ve bu rapor edilmeden geçilmedi: düzenlemeden sonra bu
oturumdan başlatılan `mobile-qa`, frontmatter sonnet/medium derken gerçekte
**`claude-opus-5` / effort `high`** ile koştu — yani eski `inherit` davranışı.

Kök neden, taze oturumla izole edildi:

| Oturum | Ajan | Çalışma zamanı |
|---|---|---|
| Düzenlemeden **önce** başlamış oturum | `mobile-qa` | `claude-opus-5` / high ✘ (frontmatter yok sayıldı) |
| Taze oturum | `test-engineer` | `claude-sonnet-5-5` / **medium** ✔ |

> **Yükleme asimetrisinin üçüncü yüzü.** `CLAUDE.md` zaten ajan **gövdesinin** diskten taze
> okunduğunu kaydediyordu. Ölçülen yeni gerçek: **`model` ve `effort` oturum başında
> çözülüyor.** Oturum içinde frontmatter'ı değiştirmek sessizce etkisizdir — ve hata
> vermediği için "uygulandı" sanılır.

Çalışma zamanı kimlikleri, doğrudan alt-ajan transkriptlerinden (`message.model`,
`requestedModel`, `effort` alanları):

| Ajan | İstenen | Gözlenen | Kanıt |
|---|---|---|---|
| `app-developer` | sonnet / high | **`claude-sonnet-5-5` / high** | doğrudan gözlem |
| `test-engineer` | sonnet / medium | **`claude-sonnet-5-5` / medium** | doğrudan gözlem |
| `code-security-reviewer` | opus / high | **`claude-opus-5-5` / high** | doğrudan gözlem |
| `ios-build-engineer` | sonnet / high | — | `app-developer` ile **aynı** yapılandırma dizesi |
| `mobile-qa` | sonnet / medium | — | `test-engineer` ile **aynı** yapılandırma dizesi |

Son iki satır çıkarımdır, gözlem değil; ama her iki alan (model=sonnet, effort=high ve
effort=medium) bağımsız olarak gözlendiği için kombinasyon güvenlidir.

**Alias çözümlemesi — dikkat:** `model: opus` *en son* Opus'a çözülüyor, yani
**`claude-opus-5-5`**, ana oturumun `claude-opus-5`'i değil. `model: sonnet` →
`claude-sonnet-5-5`. Niyet "en güncel Opus" ise doğru; tam sürüm sabitlenecekse
frontmatter'a kanonik id yazılmalı.

**Precedence, ölçümle kurulan zincir** (güçlüden zayıfa):

```
ajan frontmatter effort  >  modelSettings.<model>.effortLevel  >  effortLevel  >  CLAUDE_EFFORT (ortam)
```

Kanıt: kullanıcı ayarlarında `modelSettings.claude-sonnet-5-5.effortLevel = medium` var ve
`CLAUDE_EFFORT=high` ortamda ayarlı. Buna rağmen `app-developer` **high** ile koştu
(frontmatter kazandı), aynı oturumun ana bağlamı ise **medium** ile koştu (modelSettings
kazandı, `CLAUDE_EFFORT` ve `effortLevel: xhigh` kaybetti). Yani `sonnet/high` isteyen iki
ajan sessizce `medium`'a düşmüyor — kontrol edildi.

### Mobile MCP — yalnızca o, yalnızca yeniden etkinleştirme

`.mcp.json` **git HEAD ile birebir aynı** (son dokunan commit `20df0f7`, tüm fazlardan
önce): `npx -y @mobilenext/mobile-mcp@latest`, `MOBILEMCP_DISABLE_TELEMETRY: 1`. Koşul
karşılandığı için `.claude/settings.local.json`'daki `disabledMcpjsonServers: ["mobile-mcp"]`
kaydı kaldırıldı; dizi boşaldığı için anahtar tamamen düştü. Betik, dizide
`mobile-mcp`'den başka bir şey olsaydı **assert ile duracak** şekilde yazıldı. Başka sunucu
etkinleştirilmedi, genel MCP izni verilmedi.

`mobile-qa` ile doğrulandı — tek araç çağrısı, salt okuma:
`iPhone 17`, iOS 26.3, id `E9727C0E-073B-41CA-A497-EC24878058B5`, state `online`.
**Mobile MCP bağlı.** Uygulama başlatılmadı, veri ve Simulator durumu değişmedi.

Not: `@latest` her çağrıda en yeni sürümü çeker. Bu önceden var olan yapılandırmadır ve
görev metni değiştirmeyi yasakladı; tedarik zinciri açısından kayda geçiyor.

### `autoContinueAtUsageLimit`

Üç ayar dosyasının **hiçbirinde ayarlı değil** (`~/.claude/settings.json`,
`.claude/settings.json`, `.claude/settings.local.json`), managed-settings yok. Yani ürün
varsayılanında. Görev metni gereği **değiştirilmedi**.

### Bağımsız güvenlik incelemesi — ONAY, bloke eden bulgu yok

`code-security-reviewer` (opus/high, 32 araç çağrısı) Phase 6 diff'ini commit öncesi
inceledi. Doğruladığı şeyler: yetki genişletmesi yok (`mobile-qa:4`
`disallowedTools: Edit, Write` ve `code-security-reviewer:4` `tools: Read, Bash` yerinde),
`enabledPlugins` kaybı yok, üç anahtar şemaya uygun, yeni hook/izin kuralı yok, `.env`
geçmişte hiç commit edilmemiş, ürün kodu dokunulmamış.

**Bulduğu en değerli şey, bağımsız olarak doğrulandı: `bashOutputMaxChars: 8000` eşiği
`test:grammar`'a bir tutam uzakta.** Beş kapının çıktı boyutları ölçüldü:

| Kapı | Karakter | Limitin yüzdesi |
|---|---|---|
| `npx tsc --noEmit` | 0 | — |
| `npm run test:quiz` | 2.221 | %27 |
| `npm run validate:vocab` | 4.030 | %50 |
| `npm run test:srs` | 5.662 | %70 |
| **`npm run test:grammar`** | **7.690** | **%96** |

Önizleme çıktının **başını** verir, test süitlerinin pass/fail özeti ise **sonundadır**.
`scripts/grammar-stress-test.ts`'e birkaç case eklemek `test:grammar`'ı eşiğin üstüne
taşır; o andan sonra satır içinde yalnızca geçen satırlar görünür ve verdict gizlenir —
`find-polluter.sh` sınıfının aynısı, ama bu kez bir **regresyon kapısında**.

Reviewer ayrıca eşiğin canlı olduğunu kendi ölçtü: 7.818 karakter tam geldi, 8.118
karakter dosyaya düştü ve ~%25 önizleme verildi; `Read` ile tamamı geri alındı.

Alınan aksiyon: `CLAUDE.md`'ye kural yazıldı (`| tail -40` ya da kaydedilen dosyayı
`Read`). Değer o anda değiştirilmedi, çünkü bugün gerçek kayıp yoktu (7.690 < 8.000) ve
8.000 kullanıcının onayladığı pilottu. **Kullanıcı 2026-11-29'da öneriyi kabul etti ve
12.000 uygulandı** — aşağıdaki "Nihai değerler" bölümüne bak.

**Öneri: 12.000.** Gerekçe ölçülü: 8.000'in tasarrufu zaten küçük (349 sonuçtan 6'sı,
oturum başına ~15,4 K token **bir kez**), ama `test:grammar`'a %4 pay bırakıyor. 12.000
grammar kapısına %56 pay verir ve ölçülen p99'un (12.317) hemen altında kaldığı için en
büyük dökümleri yine kısaltır. 16.000 önerilmiyor: ölçülen maksimum 15.937 olduğundan
16.000 **hiçbir şeyi** kısaltmaz, yani tasarrufun tamamını geri verir.

Diğer P2'ler, hepsi **önceden var olan** veya bilgi amaçlı:

- `.mcp.json:5` → `@mobilenext/mobile-mcp@latest` sürüm pinli değil; her oturum npm'den en
  yeniyi indirip çalıştırıyor. Simulator kontrolü olan bir süreç için tedarik zinciri
  riski. Görev metni `.mcp.json`'ı değiştirmeyi yasakladı → **pinlemek önerilir, yapılmadı.**
- MCP sunucu talimatı, MCP aracı **olmayan** ajanların bağlamına da giriyor (reviewer
  `tools: Read, Bash` ile aldı) — kalıcı ~200 token, bağlam disiplini bölümüne ters.
- `.claude/settings.local.json:5` → `Bash(npx tsx:*)` izni herhangi bir TS dosyasını
  onaysız koşturmaya izin verir. Test süitleri için makul, önceden var, kayda geçti.
- `enableArtifact: false` artık bu projede artifact/doküman üretimini kapatıyor. İstenen
  buydu; yine de doküman çıktısı gerekirse ayarı geri almak gerekir.

İki düzeltme daha reviewer'ın işaretiyle yapıldı: `CLAUDE.md`'de *"gerekirse beş ajanın
tamamını kullan"* ile `en az sayıda ajan` kuralı arasındaki öncelik yazıldı, ve *"ayarı
kaldır"* ifadesi **raporla / kaldırmak için sor** biçimine çevrildi (onaylanmış bir
yapılandırmayı sessizce geri almaya kapı açıyordu).

**Reviewer'ın "doğrulanamadı" dediği iki şey bizde doğrulanmış durumda:**

- *"frontmatter `effort` gerçekten okunuyor mu, içeriden gözlemlenemiyor"* — alt-ajan
  transkriptinin `effort` alanından gözlendi: `app-developer` **high**, `test-engineer`
  **medium**. Üstelik `app-developer` kullanıcı ayarındaki `sonnet → medium`'a rağmen high
  aldı, yani okunuyor **ve** kazanıyor.
- *"çıplak `fable` takma adı `Agent` aracının `model` parametresinde kabul ediliyor mu"* —
  aracın şemasındaki enum `["sonnet","opus","haiku","fable"]`, yani kabul ediliyor.

Reviewer'ın bir gözlemi de bu dalda zaten kayıtlıydı ama tekrar doğrulandı:
`autoCompactWindow` şemada `minimum: 100000` taşıyor.

### Nihai değerler (2026-11-29, kullanıcı onayıyla)

İki pilot değer, kalite tarafı ağır bastığı için yükseltildi. Diğer her şey korundu:
`enableArtifact: false`, `enabledPlugins`, beş ajanın `model`/`effort` yapılandırması,
Quality First politikası ve Mobile MCP'nin etkin durumu **değişmedi**.

| Ayar | Pilot | Nihai | Gerekçe |
|---|---|---|---|
| `autoCompactWindow` | 200.000 | **300.000** | Compaction kayıplı bir yeniden yazım. 200.000 compaction'ı ~4,0'a çıkarıyordu; 300.000 ~2,4'te tutuyor. **(ÇIKARIM)** ortalama bağlam ~174.289, ölçülen 283.961'e karşı **−39 %** (200.000'deki −56 % yerine). 17 puan tasarruf, compaction sayısında %40 azalma karşılığında verildi. |
| `bashOutputMaxChars` | 8.000 | **12.000** | `test:grammar` 7.690 karakter: 8.000'de limitin %96'sı, 12.000'de **%64**. Ölçülen p99 12.317'nin hemen altında kaldığı için en büyük dökümleri yine kısaltır. 16.000 seçilmedi: ölçülen maksimum 15.937 olduğundan hiçbir şeyi kısaltmaz. |

Şemaya karşı yeniden doğrulandı: `autoCompactWindow` `minimum: 100000` üstünde,
`bashOutputMaxChars` 4.000–128.000 sınırı içinde, tipler uyumlu, şema dışı anahtar yok.
Geçersiz kılma yok: `BASH_MAX_OUTPUT_LENGTH` ayarlı değil, per-model `autoCompactWindow`
hiçbir yerde tanımlı değil, managed-settings dosyası yok.

`CLAUDE.md`'deki yanlış-temiz kuralı yeni eşiğe göre güncellendi ve yanına bir madde daha
eklendi: **kapı sonucu gerçek çıkış kodundan doğrulanır.** Gerekçe bu oturumda yaşandı —
`npm run x | grep ...; echo $?` kalıbı grep'in kodunu ölçer, süitin değil; süitin kendi
kodu için `${PIPESTATUS[0]}` gerekir.

### Ölçülemeyenler

- **Abonelik kotası tasarrufu.** Elimizdeki tek ölçüm cache_read/cache_write/output; bunlar
  kota ile aynı şey değil. Yukarıdaki yüzdeler kota tasarrufu olarak sunulamaz.
- **Compaction sıklığının gerçek etkisi.** 200.000'in kaliteye etkisi uzun bir gerçek
  oturum gerektirir; tablo çıkarımdır.
- **`autoCompactWindow`'un izole etkisi.** Kısa probe oturumlarında compaction hiç
  tetiklenmediği için ayrı ölçülemedi.

## 8. Mevcut durum (2026-11-28)

| | |
|---|---|
| PR #2 | `chore/agent-infrastructure` — ajan altyapısı + CI, **merge edildi** (`0d7e302`) |
| PR #1 | `fix/quiz-duplicate-translations` — Quiz mükerrer çeviri düzeltmesi, **merge edildi** (`ff3068a`) |
| `main` | Beş ajan tanımı, `ci.yml` ve quiz düzeltmesi artık `main`'de |
| Testler (`main`) | tsc temiz · quiz 16/16 · SRS 57/57 · gramer 227 toplam / 217 pass / 0 fail / 10 known limit · kelime 1000 temiz |
| `main` koruması | Ruleset **WordSwipe - Main Protection** aktif: zorunlu check `Types and test suites`, 0 onay, force push ve dal silme kapalı, bypass yok |
| Simulator | iPhone 17, iOS 26.3 — `com.anilgoktepe.wordswipe` çalışır durumda |
| Computer Use | Bu ortamda **mevcut değil** |

### Otomasyon olgunluğu

| Yetenek | Durum |
|---|---|
| Uzman ajan çağırma | **Hazır** — beşi de kayıtlı, çağrıldı |
| Otomatik testler | **Hazır** — 5 paket, tek komutla |
| iOS derleme | **Hazır ama kırılgan** — `xcodebuild` yolu çalışıyor, Podfile yaması kalıcı değil |
| iOS QA (Mobile MCP) | **Hazır ve kullanıldı** — 2026-11-27'de `mobile-qa` Quiz ekranının tam fonksiyonel QA'sini yaptı: 11 soru, mükerrer seçenek yok, XP/SRS ayrışması doğru, crash 0. Not: uygulamanın a11y hiyerarşisi butonları yayınlamıyor, seçenek metinleri screenshot'tan okundu — `testID` eklemek otomasyonu kolaylaştırır |
| Bağımsız kod incelemesi | **Hazır** — gerçek bulgular üretti |
| GitHub PR | **Hazır** — `gh` 2.105.0 kurulu ve yetkili (`repo`, `workflow` scope'ları dahil); PR açma/güncelleme/koşu okuma otomatik |
| GitHub Actions CI | **Çalışıyor** — `.github/workflows/ci.yml`; beş paket `main`'e açılan her PR'da ve merge sonrası `main`'de koşar. `a023ff9` üzerinde quiz suite'i ilk kez gerçek CI'da koştu: 16/16 |
| Computer Use | **Yok** — bu ortamda hiçbir desktop kontrol aracı mevcut değil |

### Açık konular

- **`scripts/srs-test.ts` kopyası üretimden sapmış.** Doğru-cevap yolunda `seenCount` güncellemesi eksik (`AppContext.tsx` → `MARK_WORD_LEARNED` onu artırıyor). Bu alanı bozan bir regresyon 57 testin tamamını yeşil bırakır. Düzeltmesi SRS reducer'ına dokunur → onay gerekir.
- `ios/Podfile` deployment-target yaması kalıcı değil — `ios/` gitignore'da ve prebuild ile silinir. Kalıcı çözüm: Expo config plugin. Prebuild öncesi Podfile `ios/` dışına kopyalanmalı. **Güncelleme 2026-12-07:** PR #13 bu plugin'i ekledi (`plugins/withIosNativeFixes.js`). **Güncelleme 2026-12-08:** Expo SDK 58 dalında gereksizleşti ve kaldırıldı (taban Expo autolinking'de); ana checkout SDK 55'te kaldıkça Podfile notu geçerli.
- Eski `com.wordswipe.app` kurulumu simulator'da duruyor; içinde eski AsyncStorage verisi olabilir. **Onaysız silinmemeli.** (Not: bu id hâlâ `app.json`'da Android paket adı olarak canlı — iOS tarafında kullanılmıyor.)
- **`QuizScreen.tsx:155` — `ADD_XP`, `isFirstAttempt` guard'ının dışında.** Yanlış-sonra-doğru cevap tam baz XP alıyor, ama doğru biçimde "öğrenildi" sayılmıyor. 2026-11-27 simulator koşusunda aritmetikle doğrulandı: gözlenen +56 = 10×5 baz + 6 seri bonusu; ilk denemede doğru 9 cevap 51 verirdi. PR #1'in getirdiği bir regresyon **değil** — o PR XP/SRS mantığına dokunmadı. Düzeltmesi XP davranışını değiştirir, onay gerekir.
- **`main` push tetikleyicisi pratikte henüz doğrulanmadı.** `push: branches: [main]` ilk kez bu dalla geliyor; tanım gereği yalnızca `main`'e merge olduğunda ateşlenir. Gerçek doğrulaması bu PR merge edildikten sonra yapılabilir.
- `concurrency.cancel-in-progress: true` bilerek korundu. Yeni `push: [main]` tetikleyicisi ilk kez `refs/heads/main` grubunu var ediyor: 15 dakika içinde iki ardışık merge olursa ilk `main` koşusu iptal edilir ve o commit yeşil kayıt bırakmaz. Tek geliştiricili projede pratikte görülmez; gerekirse tek satır çözümü var (`cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}`). PR koşuları ile `main` koşuları farklı gruplarda, birbirini iptal etmiyor.
- `npm ci` 47 güvenlik açığı bildiriyor (2 kritik). CI'ı etkilemiyor (sır yok, yalnızca test koşuyor) ama ayrı bir iş olarak takip edilmeli.
