# antifragile

> Bu kitabın **hub klasörü**. Kitaba dair her şey (config, meta, prompt, upload pack) burada; render çıktıları `public/` ve `out/` altında, aşağıda linkli.

## Dosyalar

| | Konum | Not |
|---|---|---|
| 🎬 Final video | `out/antifragile.mp4` _(yok)_ | render çıktısı |
| 🖼️ Thumbnail | `out/thumbnail-antifragile.png` _(yok)_ | YouTube kapak |
| 📝 YouTube pack | `books/antifragile/youtube.md` _(yok)_ | başlık/açıklama/tag/bölümler |
| 💬 Captions (CC) | `public/captions/antifragile.clean.vtt` _(yok)_ | YouTube'a "With timing" yükle |
| 💬 Captions (ham) | [`public/captions/antifragile.vtt`](../../public/captions/antifragile.vtt) | kelime-zamanlı (karaoke kaynağı) |
| 🎙️ Audio | `public/audio/antifragile.m4a` _(yok)_ | NotebookLM sesi |
| 🖼️ Scene images | [`public/scenes/antifragile/`](../../public/scenes/antifragile) | Flux görselleri |
| ✍️ NotebookLM prompt | [`books/antifragile/prompt.notebooklm.md`](prompt.notebooklm.md) | orijinal analiz açısı |
| 📖 Manifest | [`books/antifragile/book.json`](book.json) | book.json (slug/başlık/engine) |
| ⚙️ Vox config | `books/antifragile/config.vox.json` _(yok)_ | render config (beats/captions) |
| ⚙️ YouTube meta | `books/antifragile/youtube-meta.json` _(yok)_ | SEO/meta + thumbnail brief |
| 🎞️ Render chunks | `out_Vox-antifragile_chunks/` _(yok)_ | ara mp4 parçaları + parts.txt |

## Yükleme sırası
1. `out/antifragile.mp4` yükle
2. Başlık + açıklama (bölümler tıklanabilir olur) + tag → [youtube.md](youtube.md)
3. Thumbnail → `out/thumbnail-antifragile.png`
4. CC → `antifragile.clean.vtt` ("With timing")
5. **Altered content = Yes** (sentetik ses)

## Yeniden üretmek
```bash
node scripts/make-book.js --slug=antifragile --title="antifragile"
```
