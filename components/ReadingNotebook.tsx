"use client";

import LingMail, { PageComment, usePageComments } from "@/components/LingMail";

import {
  BookOpenCheck,
  ChevronDown,
  Copy,
  LoaderCircle,
  MessageCircleHeart,
  Pin,
  RefreshCw,
  Share2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  getTraces,
  rememberCoRead,
  rememberSyncedNotes,
  syncBookNotes,
  saveTrace,
  type CoReadingTrace,
} from "@/lib/local-reading";
import { appFetch } from "@/lib/platform";

export type NotebookBook = { bookId: string; title: string; author?: string };

type NoteItem = {
  id: string;
  chapterUid: number | null;
  chapterTitle: string | null;
  content: string;
  sourceText: string | null;
  range: string | null;
  createdAt: string | null;
};

type HighlightItem = {
  id: string;
  chapterUid: number | null;
  chapterTitle: string | null;
  text: string;
  range: string | null;
  createdAt: string | null;
};

type NotesPayload = {
  book: { bookId: string; title: string; author: string; deepLink: string | null };
  highlights: HighlightItem[];
  notes: NoteItem[];
  capability: { fullTextAvailable: false; preciseChapterLinkAvailable: false };
};

type AyaTarget = {
  chapterUid: number | null;
  chapterTitle: string | null;
  highlightId?: string;
  noteId?: string;
  sourceText?: string;
  sourceNote?: string;
};

type CardTheme = "classic" | "calendar" | "ink" | "botanical" | "postcard" | "margin" | "night";
type CardFont = "song" | "hei" | "bold" | "mono" | "longcang" | "mashan";
type CardPaper = "ivory" | "mint" | "blue" | "rose" | "white";
type DisplayNote = { text: string; thought?: string; chapter: string; date: string };

const cardThemes: Array<{ id: CardTheme; label: string }> = [
  { id: "classic", label: "经典" }, { id: "calendar", label: "日历" }, { id: "ink", label: "墨白" },
  { id: "botanical", label: "植物标本" }, { id: "postcard", label: "明信片" },
  { id: "margin", label: "书页边注" }, { id: "night", label: "夜读" },
];
const cardFonts: Array<{ id: CardFont; label: string }> = [
  { id: "song", label: "思源宋体" }, { id: "hei", label: "思源黑体" },
  { id: "bold", label: "思源粗宋" }, { id: "mono", label: "思源等宽" },
  { id: "longcang", label: "龙藏书法" }, { id: "mashan", label: "马善政书法" },
];
const cardPapers: Array<{ id: CardPaper; label: string }> = [
  { id: "ivory", label: "暖纸" }, { id: "mint", label: "薄荷" }, { id: "blue", label: "雾蓝" },
  { id: "rose", label: "浅粉" }, { id: "white", label: "纯白" },
];

function loadCardStyle() {
  try {
    const saved = JSON.parse(window.localStorage.getItem("reading-room:note-card-style") || "{}") as Record<string, string>;
    return {
      theme: cardThemes.find((item) => item.id === saved.theme)?.id ?? "classic",
      font: cardFonts.find((item) => item.id === saved.font)?.id ?? "song",
      paper: cardPapers.find((item) => item.id === saved.paper)?.id ?? "ivory",
    };
  } catch { return { theme: "classic" as CardTheme, font: "song" as CardFont, paper: "ivory" as CardPaper }; }
}

type Props = {
  books: NotebookBook[];
  bookId?: string;
  onBookChange: (bookId: string) => void;
};

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
}

function shortDate(value: string | null) {
  if (!value) return "时间未提供";
  return new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric" }).format(new Date(value));
}

export default function ReadingNotebook({ books, bookId, onBookChange }: Props) {
  const [payload, setPayload] = useState<NotesPayload | null>(null);
  const comments=usePageComments(bookId||"");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [ayaTarget, setAyaTarget] = useState<AyaTarget | null>(null);
  const [question, setQuestion] = useState("");
  const [discussion, setDiscussion] = useState("");
  const [toast, setToast] = useState("");
  const [traceVersion, setTraceVersion] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [displayNote, setDisplayNote] = useState<DisplayNote | null>(null);
  const [cardTheme, setCardTheme] = useState<CardTheme>("classic");
  const [cardFont, setCardFont] = useState<CardFont>("song");
  const [cardPaper, setCardPaper] = useState<CardPaper>("ivory");

  useEffect(() => {
    const saved = loadCardStyle();
    setCardTheme(saved.theme); setCardFont(saved.font); setCardPaper(saved.paper);
  }, []);
  useEffect(() => {
    window.localStorage.setItem("reading-room:note-card-style", JSON.stringify({ theme: cardTheme, font: cardFont, paper: cardPaper }));
  }, [cardTheme, cardFont, cardPaper]);


  useEffect(() => {
    const retry = () => setReloadToken((value) => value + 1);
    window.addEventListener("reading-room:retry-sync", retry);
    return () => window.removeEventListener("reading-room:retry-sync", retry);
  }, []);

  useEffect(() => {
    if (!bookId) { setPayload(null); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      window.localStorage.setItem("reading-room:v1:notes-filter", bookId);
      setLoading(true);
      setPayload(null);
      setError("");
      window.dispatchEvent(new Event("reading-room:sync-start"));
      appFetch(`/api/weread/notes?book_id=${encodeURIComponent(bookId)}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json() as NotesPayload & { error?: string };
        if (!response.ok) throw new Error(data.error || "笔记暂时没有同步好");
        return { data, stale: response.headers.get("X-Reading-Room-Cache") === "stale" };
      })
      .then(({ data, stale }) => {
        setPayload(data);
        rememberSyncedNotes(data.notes.map((note) => ({ id: `${data.book.bookId}:${note.id}`, createdAt: note.createdAt })));
        syncBookNotes({
          book: { bookId: data.book.bookId, title: data.book.title, author: data.book.author, deepLink: data.book.deepLink },
          highlights: data.highlights.map((item) => ({ ...item, createdAt: item.createdAt || "" })),
          notes: data.notes.map((item) => ({ ...item, createdAt: item.createdAt || "" })),
        });
        if (!stale) window.dispatchEvent(new Event("reading-room:sync-success"));
      })
      .catch((reason) => {
        if (controller.signal.aborted) return;
        const message = reason instanceof Error ? reason.message : "笔记暂时没有同步好";
        setError(message);
        window.dispatchEvent(new Event("reading-room:data-error"));
        window.dispatchEvent(new CustomEvent("reading-room:sync-error", { detail: { message } }));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [bookId, reloadToken]);

  useEffect(() => {
    if (!ayaTarget) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [ayaTarget]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const traces = useMemo(() => {
    void traceVersion;
    return payload ? getTraces(payload.book.bookId) : [];
  }, [payload, traceVersion]);
  const chapterGroups = useMemo(() => {
    if (!payload) return [];
    const groups = new Map<string, {
      uid: number | null;
      title: string;
      highlights: HighlightItem[];
      notes: NoteItem[];
      traces: CoReadingTrace[];
    }>();
    const groupFor = (uid: number | null, title: string | null) => {
      const key = String(uid ?? "unknown");
      if (!groups.has(key)) groups.set(key, { uid, title: title || "章节未标注", highlights: [], notes: [], traces: [] });
      return groups.get(key)!;
    };
    payload.highlights.forEach((item) => groupFor(item.chapterUid, item.chapterTitle).highlights.push(item));
    payload.notes.forEach((item) => groupFor(item.chapterUid, item.chapterTitle).notes.push(item));
    traces.forEach((item) => groupFor(item.chapterUid ?? null, item.chapterTitle ?? null).traces.push(item));
    return [...groups.values()];
  }, [payload, traces]);

  const contextText = useMemo(() => {
    if (!payload || !ayaTarget) return "";
    return [
      `《${payload.book.title}》`,
      payload.book.author ? `作者：${payload.book.author}` : "",
      `章节：${ayaTarget.chapterTitle || "章节名称暂缺"}`,
      ayaTarget.sourceText ? `\n【我的微信读书划线】\n${ayaTarget.sourceText}` : "",
      ayaTarget.sourceNote ? `\n【璟璟原有笔记】\n${ayaTarget.sourceNote}` : "",
      `\n【我想和小令聊】\n${question.trim()}`,
    ].filter(Boolean).join("\n");
  }, [ayaTarget, payload, question]);

  function callAya(target: AyaTarget) {
    setAyaTarget(target);
    setQuestion("");
    setDiscussion("");
    window.dispatchEvent(new CustomEvent("reading-room:review"));
  }

  async function shareWithAya() {
    if (!payload || !contextText) return;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `和小令共读《${payload.book.title}》`, text: contextText });
        rememberCoRead({ bookId: payload.book.bookId, title: payload.book.title, author: payload.book.author });
        setToast("共读上下文已交给系统分享");
        return;
      } catch (reason) {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
      }
    }
    await copyText(contextText);
    rememberCoRead({ bookId: payload.book.bookId, title: payload.book.title, author: payload.book.author });
    setToast("共读上下文已复制，去找小令吧 🐷");
  }

  function keepTrace() {
    if (!payload || !ayaTarget || (!question.trim() && !discussion.trim())) {
      setToast("先写下问题或讨论内容，再留在书页里");
      return;
    }
    saveTrace({
      id: crypto.randomUUID(),
      bookId: payload.book.bookId,
      bookTitle: payload.book.title,
      author: payload.book.author,
      chapterUid: ayaTarget.chapterUid,
      chapterTitle: ayaTarget.chapterTitle,
      highlightId: ayaTarget.highlightId ?? null,
      noteId: ayaTarget.noteId ?? null,
      sourceText: ayaTarget.sourceText,
      sourceNote: ayaTarget.sourceNote,
      question: question.trim(),
      discussion: discussion.trim(),
      createdAt: new Date().toISOString(),
    });
    setTraceVersion((value) => value + 1);
    setAyaTarget(null);
    setToast("已经留在这页的共读痕迹里");
  }

  return (
    <section className="notes-room" aria-labelledby="notes-title">
      <div className="notes-room-heading">
        <div><span className="eyebrow">MY NOTES</span><h3 id="notes-title">我的笔记</h3></div>
        <label className="book-filter">
          <span>按书筛选</span>
          <select value={bookId || ""} onChange={(event) => onBookChange(event.target.value)}>
            {books.map((book) => <option key={book.bookId} value={book.bookId}>{book.title}</option>)}
          </select>
        </label>
      </div>

      <p className="notes-privacy">只同步你的划线、想法与其合法摘要；不读取或保存付费书籍正文。</p>
      {!bookId && !error && <div className="notes-empty">我的笔记里还没有可同步的书。</div>}
      {loading && <div className="notes-loading"><LoaderCircle className="spin" size={18} />小令正在整理笔记…</div>}
      {error && <div className="notes-error"><span>{error}</span><button type="button" onClick={() => setReloadToken((value) => value + 1)}><RefreshCw size={15} />稍后再试</button></div>}
      {!loading && !error && payload && chapterGroups.length === 0 && <div className="notes-empty">这本书暂时没有可同步的划线或笔记。</div>}

      {!loading && !error && chapterGroups.map((group, index) => (
        <details className="chapter-notes" key={`${group.uid}-${group.title}`} open={index === 0}>
          <summary>
            <span><BookOpenCheck size={17} /><strong>{group.title}</strong></span>
            <small>{(group.notes.some(n=>comments.has("n-"+n.id))||group.highlights.some(h=>comments.has("h-"+h.id)))&&<b className="lm-chapter">小令留言 · </b>}{group.highlights.length} 划线 · {group.notes.length} 笔记 · {group.traces.length} 共读</small>
            <ChevronDown size={17} />
          </summary>
          <div className="chapter-note-list">
            {group.highlights.map((item) => (
              <article className="note-entry" key={`highlight-${item.id}`}>
                <div className="note-entry-meta"><span className="note-kind highlight-kind">微信读书原有划线</span><time>{shortDate(item.createdAt)}</time></div>
                <blockquote>{item.text}</blockquote>
                <div className="note-entry-actions"><button type="button" className="note-design" onClick={() => setDisplayNote({ text: item.text, chapter: group.title, date: shortDate(item.createdAt) })}>展示样式</button><button type="button" className="call-aya" onClick={() => callAya({ chapterUid: item.chapterUid, chapterTitle: item.chapterTitle, highlightId: item.id, sourceText: item.text })}>🐷 叫小令</button></div>
                <PageComment book={bookId||""} letter={comments.get("h-"+item.id)}/>
              </article>
            ))}
            {group.notes.map((item) => (
              <article className="note-entry" key={`note-${item.id}`}>
                <div className="note-entry-meta"><span className="note-kind personal-kind">璟璟原有笔记</span><time>{shortDate(item.createdAt)}</time></div>
                {item.sourceText && <blockquote>{item.sourceText}</blockquote>}
                <p>{item.content}</p>
                <div className="note-entry-actions"><button type="button" className="note-design" onClick={() => setDisplayNote({ text: item.sourceText || item.content, thought: item.sourceText ? item.content : undefined, chapter: group.title, date: shortDate(item.createdAt) })}>展示样式</button><button type="button" className="call-aya" onClick={() => callAya({ chapterUid: item.chapterUid, chapterTitle: item.chapterTitle, noteId: item.id, sourceText: item.sourceText || undefined, sourceNote: item.content })}>🐷 叫小令</button></div>
                <PageComment book={bookId||""} letter={comments.get("n-"+item.id)}/>
              </article>
            ))}
            {group.traces.map((trace) => (
              <details className="trace-entry" key={trace.id}>
                <summary><span className="note-kind trace-kind">共读小屋讨论</span><strong>这里以前和小令聊过</strong><time>{shortDate(trace.createdAt)}</time></summary>
                {trace.question && <p><b>当时想问：</b>{trace.question}</p>}
                {trace.discussion && <p><b>留下的讨论：</b>{trace.discussion}</p>}
              </details>
            ))}
          </div>
        </details>
      ))}

      {displayNote && payload && <div className="note-design-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDisplayNote(null); }}>
        <section className="note-design-sheet" role="dialog" aria-modal="true" aria-labelledby="note-design-title">
          <header><div><span className="eyebrow">NOTE DISPLAY</span><h3 id="note-design-title">笔记展示</h3></div><button type="button" aria-label="关闭展示设置" onClick={() => setDisplayNote(null)}><X size={20}/></button></header>
          <div className={`note-card-preview theme-${cardTheme} font-${cardFont} paper-${cardPaper}`}>
            <div className="note-card-ornament" aria-hidden="true">{cardTheme === "botanical" ? "✿" : cardTheme === "postcard" ? "✉" : cardTheme === "night" ? "☾" : cardTheme === "margin" ? "❧" : ""}</div>
            <div className="note-card-top">{cardTheme === "calendar" ? <><strong>{displayNote.date}</strong><span>阅读摘记</span></> : <><strong>《{payload.book.title}》</strong><span>摘录于 {displayNote.date}</span></>}</div>
            <blockquote>{displayNote.text}</blockquote>
            {displayNote.thought && <p className="note-card-thought">{displayNote.thought}</p>}
            <footer><span>{displayNote.chapter}</span><strong>{payload.book.author || payload.book.title}</strong></footer>
          </div>
          <div className="note-design-options">
            <fieldset><legend>主题</legend><div className="note-option-row">{cardThemes.map((item) => <button key={item.id} type="button" aria-pressed={cardTheme === item.id} onClick={() => setCardTheme(item.id)}>{item.label}</button>)}</div></fieldset>
            <fieldset><legend>字体</legend><div className="note-option-row">{cardFonts.map((item) => <button key={item.id} type="button" aria-pressed={cardFont === item.id} onClick={() => setCardFont(item.id)}>{item.label}</button>)}</div></fieldset>
            <fieldset><legend>背景</legend><div className="note-option-row note-color-row">{cardPapers.map((item) => <button key={item.id} type="button" className={`paper-swatch paper-${item.id}`} aria-label={item.label} title={item.label} aria-pressed={cardPaper === item.id} onClick={() => setCardPaper(item.id)} />)}</div></fieldset>
          </div>
          <div className="note-design-footer"><button type="button" onClick={async () => { await copyText(`${displayNote.text}${displayNote.thought ? `\n\n${displayNote.thought}` : ""}\n——《${payload.book.title}》`); setToast("笔记文字已复制"); }}>复制文字</button><button type="button" onClick={() => setDisplayNote(null)}>确定</button></div>
        </section>
      </div>}

      {ayaTarget && payload && (
        <div className="aya-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAyaTarget(null); }}>
          <section className="aya-sheet" role="dialog" aria-modal="true" aria-labelledby="aya-title">
            <header><div><span className="eyebrow">READ WITH LING</span><h3 id="aya-title">🐷 叫小令</h3></div><button type="button" onClick={() => setAyaTarget(null)} aria-label="关闭"><X size={20} /></button></header>
            <div className="aya-body scrollbar-thin">
              <div className="aya-book"><strong>《{payload.book.title}》</strong><span>{ayaTarget.chapterTitle || "章节名称暂缺"}</span></div>
              {ayaTarget.sourceText && <label className="aya-source"><span>微信读书原有划线</span><textarea value={ayaTarget.sourceText} readOnly rows={3} /></label>}
              {ayaTarget.sourceNote && <label className="aya-source"><span>璟璟原有笔记</span><textarea value={ayaTarget.sourceNote} readOnly rows={3} /></label>}
              <label className="aya-field"><span>想问小令什么？</span><textarea value={question} onChange={(event) => setQuestion(event.target.value)} rows={3} placeholder="不写问题也可以直接寄出这段。" /></label>
              <LingMail page={{ book:payload.book.bookId, title:payload.book.title, author:payload.book.author||"", chapter:ayaTarget.chapterTitle||"", mark:ayaTarget.noteId ? "n-"+ayaTarget.noteId : "h-"+ayaTarget.highlightId, quote:ayaTarget.sourceText||"", note:ayaTarget.sourceNote||"" }} question={question} sent={()=>setQuestion("")}/>
              <details className="aya-context"><summary>查看将发送的共读上下文</summary><pre>{contextText}</pre></details>
              <label className="aya-field"><span>把聊完后的内容留在这里 <small>可选，本机保存</small></span><textarea value={discussion} onChange={(event) => setDiscussion(event.target.value)} rows={4} placeholder="把想留下的讨论贴回来，不保存整本书正文。" /></label>
            </div>
            <footer>
              <button type="button" className="aya-copy" onClick={async () => { await copyText(contextText); rememberCoRead({ bookId: payload.book.bookId, title: payload.book.title, author: payload.book.author }); setToast("共读上下文已复制，去找小令吧 🐷"); }}><Copy size={17} />复制</button>
              <button type="button" className="aya-share" onClick={shareWithAya}><Share2 size={17} />分享</button>
              <button type="button" className="aya-pin" onClick={keepTrace}><Pin size={17} />留在书页里</button>
            </footer>
          </section>
        </div>
      )}
      {toast && <div className="local-toast"><MessageCircleHeart size={16} />{toast}</div>}
    </section>
  );
}
