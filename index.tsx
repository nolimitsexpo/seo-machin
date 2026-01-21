import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { GoogleGenAI, Type } from "@google/genai";

// --- Types ---
interface SiteAnalysis {
  niche: string;
  language: string;
  langCode: string;
  intent: string;
  tone: string;
  summary: string;
}

interface TrendItem {
  keyword: string;
  score: number;
  direction: 'rising' | 'stable' | 'explosive';
  context: string;
}

interface SEOArticle {
  title: string;
  metaDescription: string;
  slug: string;
  content: string;
  heroImage?: string;
  middleImage?: string;
  bottomImage?: string;
  focusKeyword: string;
}

const COUNTRIES = [
  { code: 'US', name: 'United States' },
  { code: 'SA', name: 'Saudi Arabia' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'FR', name: 'France' },
  { code: 'MA', name: 'Morocco' },
  { code: 'DE', name: 'Germany' },
  { code: 'CA', name: 'Canada' },
  { code: 'AU', name: 'Australia' },
  { code: 'IN', name: 'India' },
];

const App: React.FC = () => {
  const [step, setStep] = useState<'landing' | 'input' | 'analyzing' | 'trends' | 'generating' | 'article'>('landing');
  const [url, setUrl] = useState('');
  const [country, setCountry] = useState('US');
  const [analysis, setAnalysis] = useState<SiteAnalysis | null>(null);
  const [trends, setTrends] = useState<TrendItem[]>([]);
  const [article, setArticle] = useState<SEOArticle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY || '' });

  const startAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url) return;
    setStep('analyzing');
    setError(null);

    try {
      const analysisResponse = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: `Analyze this website: ${url}. Identify niche, audience intent, tone, and the PRIMARY language. Return JSON.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              niche: { type: Type.STRING },
              language: { type: Type.STRING },
              langCode: { type: Type.STRING },
              intent: { type: Type.STRING },
              tone: { type: Type.STRING },
              summary: { type: Type.STRING }
            },
            required: ['niche', 'language', 'langCode', 'intent', 'tone', 'summary']
          }
        }
      });

      const analysisData = JSON.parse(analysisResponse.text) as SiteAnalysis;
      setAnalysis(analysisData);

      const trendsResponse = await ai.models.generateContent({
        model: 'gemini-3-pro-preview',
        contents: `Identify 5 trending topics in ${country} related to ${analysisData.niche} in ${analysisData.language}.`,
        config: {
          tools: [{ googleSearch: {} }],
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                keyword: { type: Type.STRING },
                score: { type: Type.NUMBER },
                direction: { type: Type.STRING, enum: ['rising', 'stable', 'explosive'] },
                context: { type: Type.STRING }
              },
              required: ['keyword', 'score', 'direction', 'context']
            }
          }
        }
      });

      setTrends(JSON.parse(trendsResponse.text));
      setStep('trends');
    } catch (err: any) {
      setError(err.message || "Site scanning failed. Please check the URL.");
      setStep('input');
    }
  };

  const generateArticle = async (trend: TrendItem) => {
    setStep('generating');
    setError(null);

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3-pro-preview',
        contents: `Write a 1200-word RankMath SEO article in ${analysis?.language} for the website ${url}. 
        Focus Keyword: ${trend.keyword}. 
        
        STRICT SEO RULES:
        1. Include at least 3 high-authority EXTERNAL LINKS (to reputable sources like Wikipedia, news outlets, or official industry sites).
        2. Ensure the external links are placed naturally on relevant anchor text.
        3. Use H1, H2, and H3 tags for structure.
        4. Output the main body text as 'content' in valid HTML format.
        5. Provide 3 specific image prompts: heroImage, middleImage, bottomImage.`,
        config: {
          tools: [{ googleSearch: {} }],
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              metaDescription: { type: Type.STRING },
              slug: { type: Type.STRING },
              content: { type: Type.STRING },
              heroPrompt: { type: Type.STRING },
              middlePrompt: { type: Type.STRING },
              bottomPrompt: { type: Type.STRING }
            },
            required: ['title', 'metaDescription', 'slug', 'content', 'heroPrompt', 'middlePrompt', 'bottomPrompt']
          }
        }
      });

      const articleData = JSON.parse(response.text);

      const [heroImgRes, midImgRes, botImgRes] = await Promise.all([
        ai.models.generateContent({
          model: 'gemini-2.5-flash-image',
          contents: { parts: [{ text: articleData.heroPrompt }] },
          config: { imageConfig: { aspectRatio: "16:9" } }
        }),
        ai.models.generateContent({
          model: 'gemini-2.5-flash-image',
          contents: { parts: [{ text: articleData.middlePrompt }] },
          config: { imageConfig: { aspectRatio: "4:3" } }
        }),
        ai.models.generateContent({
          model: 'gemini-2.5-flash-image',
          contents: { parts: [{ text: articleData.bottomPrompt }] },
          config: { imageConfig: { aspectRatio: "4:3" } }
        })
      ]);

      const getBase64 = (res: any) => {
        const part = res.candidates[0].content.parts.find((p: any) => p.inlineData);
        return part ? `data:image/png;base64,${part.inlineData.data}` : undefined;
      };

      setArticle({
        ...articleData,
        focusKeyword: trend.keyword,
        heroImage: getBase64(heroImgRes),
        middleImage: getBase64(midImgRes),
        bottomImage: getBase64(botImgRes)
      });
      setStep('article');
    } catch (err: any) {
      setError("Content generation failed. Please try another keyword.");
      setStep('trends');
    }
  };

  const notifyCopy = (msg: string) => {
    setCopyStatus(msg);
    setTimeout(() => setCopyStatus(null), 3000);
  };

  const copyIndividual = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    notifyCopy(`${label} copied successfully`);
  };

  const copyImage = (base64: string, label: string) => {
    navigator.clipboard.writeText(base64);
    notifyCopy(`${label} base64 copied`);
  };

  const copyForWordPress = () => {
    if (!article) return;
    let cleanedContent = article.content.replace(/\[Internal Link:.*?\]/g, "");
    const wpContent = `<h1>${article.title}</h1>\n${cleanedContent}`;
    navigator.clipboard.writeText(wpContent);
    notifyCopy("Article body copied for WordPress");
  };

  const downloadWXR = () => {
    if (!article) return;

    const dateStr = new Date().toISOString();
    const wpDate = dateStr.replace('T', ' ').substring(0, 19);
    
    let wxr = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0"
	xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/"
	xmlns:content="http://purl.org/rss/1.0/modules/content/"
	xmlns:wfw="http://wellformedweb.org/CommentAPI/"
	xmlns:dc="http://purl.org/dc/elements/1.1/"
	xmlns:wp="http://wordpress.org/export/1.2/"
>
<channel>
	<title>TrendSEO AI Export</title>
	<link>http://trendseo.ai</link>
	<description>Automated SEO Article</description>
	<pubDate>${new Date().toUTCString()}</pubDate>
	<language>${analysis?.langCode || 'en-US'}</language>
	<wp:wxr_version>1.2</wp:wxr_version>

	<item>
		<title><![CDATA[${article.title}]]></title>
		<link>http://localhost/${article.slug}</link>
		<pubDate>${new Date().toUTCString()}</pubDate>
		<dc:creator><![CDATA[TrendSEO_AI]]></dc:creator>
		<guid isPermaLink="false">http://localhost/?p=1001</guid>
		<description></description>
		<content:encoded><![CDATA[${article.content}]]></content:encoded>
		<excerpt:encoded><![CDATA[]]></excerpt:encoded>
		<wp:post_id>1001</wp:post_id>
		<wp:post_date><![CDATA[${wpDate}]]></wp:post_date>
		<wp:post_date_gmt><![CDATA[${wpDate}]]></wp:post_date_gmt>
		<wp:comment_status><![CDATA[open]]></wp:comment_status>
		<wp:ping_status><![CDATA[open]]></wp:ping_status>
		<wp:post_name><![CDATA[${article.slug}]]></wp:post_name>
		<wp:status><![CDATA[publish]]></wp:status>
		<wp:post_parent>0</wp:post_parent>
		<wp:menu_order>0</wp:menu_order>
		<wp:post_type><![CDATA[post]]></wp:post_type>
		<wp:post_password><![CDATA[]]></wp:post_password>
		<wp:is_sticky>0</wp:is_sticky>

		<wp:postmeta>
			<wp:meta_key><![CDATA[rank_math_focus_keyword]]></wp:meta_key>
			<wp:meta_value><![CDATA[${article.focusKeyword}]]></wp:meta_value>
		</wp:postmeta>
		<wp:postmeta>
			<wp:meta_key><![CDATA[rank_math_title]]></wp:meta_key>
			<wp:meta_value><![CDATA[${article.title}]]></wp:meta_value>
		</wp:postmeta>
		<wp:postmeta>
			<wp:meta_key><![CDATA[rank_math_description]]></wp:meta_key>
			<wp:meta_value><![CDATA[${article.metaDescription}]]></wp:meta_value>
		</wp:postmeta>
	</item>
</channel>
</rss>`;

    const blob = new Blob([wxr], { type: 'text/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trendseo-article.xml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    notifyCopy("WordPress import file generated. Upload in Tools -> Import.");
  };

  const copyForBlogger = () => {
    if (!article) return;
    const bloggerContent = `<!-- Meta Description: ${article.metaDescription} -->\n<h1>${article.title}</h1>\n` +
      (article.heroImage ? `<img src="${article.heroImage}" alt="${article.focusKeyword}" />\n` : '') +
      article.content + 
      (article.bottomImage ? `\n<img src="${article.bottomImage}" alt="${article.focusKeyword} Conclusion" />` : '');
    navigator.clipboard.writeText(bloggerContent);
    notifyCopy("Full HTML content copied for Blogger");
  };

  const copyFullHTML = () => {
    if (!article) return;
    const lang = analysis?.langCode || 'en';
    const fullHTML = `<!DOCTYPE html>\n<html lang="${lang}" ${lang === 'ar' ? 'dir="rtl"' : ''}>\n<head>\n<meta charset="UTF-8">\n<title>${article.title}</title>\n<meta name="description" content="${article.metaDescription}">\n</head>\n<body>\n<h1>${article.title}</h1>\n${article.heroImage ? `<img src="${article.heroImage}" alt="${article.focusKeyword}">` : ''}\n${article.content}\n${article.bottomImage ? `<img src="${article.bottomImage}" alt="${article.focusKeyword} SEO Visual">` : ''}\n</body>\n</html>`;
    navigator.clipboard.writeText(fullHTML);
    notifyCopy("Complete source code copied");
  };

  return (
    <div className="min-h-screen flex flex-col items-center bg-[#0a0c10] text-[#e1e4e8]">
      <header className="w-full h-16 border-b border-[#30363d] flex items-center justify-between px-6 bg-[#0d1117] sticky top-0 z-50">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => setStep('landing')}>
          <div className="w-8 h-8 bg-green-500 rounded flex items-center justify-center text-[#0d1117] font-bold shadow-lg shadow-green-500/20">T</div>
          <span className="text-xl font-semibold tracking-tight">TrendSEO <span className="text-green-500">AI</span></span>
        </div>
        <div className="flex items-center gap-4">
          <button className="text-sm font-medium text-[#8b949e] hover:text-white transition">Documentation</button>
          <div className="h-4 w-px bg-[#30363d]"></div>
          <button className="bg-[#21262d] border border-[#30363d] text-white px-4 py-1.5 rounded-md text-sm font-medium hover:bg-[#30363d] transition">Upgrade Plan</button>
        </div>
      </header>

      {copyStatus && (
        <div className="fixed top-20 right-8 z-[100] animate-in slide-in-from-right-full duration-300">
          <div className="bg-green-500 text-[#0d1117] px-6 py-3 rounded-lg font-bold shadow-xl flex items-center gap-3">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" /></svg>
            {copyStatus}
          </div>
        </div>
      )}

      <main className="w-full max-w-6xl p-6 md:p-12 flex flex-col gap-10">
        {error && (
          <div className="bg-red-500/10 border border-red-500/30 p-4 rounded-xl text-red-400 flex items-center gap-3">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            {error}
          </div>
        )}

        {step === 'landing' && (
          <div className="flex flex-col items-center justify-center py-20 text-center gap-10">
            <div className="space-y-4">
              <span className="bg-green-500/10 text-green-500 text-xs font-bold uppercase tracking-widest px-4 py-1.5 rounded-full border border-green-500/20">The Future of Content Creation</span>
              <h1 className="text-6xl md:text-8xl font-bold tracking-tighter text-white">Scale your niche <br/><span className="text-transparent bg-clip-text bg-gradient-to-r from-green-400 to-emerald-600">to the moon.</span></h1>
              <p className="text-xl text-[#8b949e] max-w-2xl mx-auto leading-relaxed">Scan any website, find explosive local trends, and generate SEO-optimized expert articles in seconds.</p>
            </div>
            <button onClick={() => setStep('input')} className="bg-green-500 text-[#0d1117] px-12 py-5 rounded-xl font-bold text-xl hover:scale-105 hover:brightness-110 active:scale-95 transition-all shadow-2xl shadow-green-500/20">Start Your Free Audit</button>
          </div>
        )}

        {step === 'input' && (
          <div className="max-w-2xl mx-auto w-full space-y-8 animate-in fade-in zoom-in-95 duration-500">
            <div className="bg-[#0d1117] border border-[#30363d] p-10 rounded-[2rem] shadow-2xl space-y-8">
              <div className="space-y-2">
                <h2 className="text-3xl font-bold text-white">Domain Audit</h2>
                <p className="text-[#8b949e]">Enter your URL to extract niche intelligence and trends.</p>
              </div>
              <form onSubmit={startAnalysis} className="space-y-6">
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-[#8b949e]">Site URL</label>
                  <input type="url" placeholder="https://example.com" required value={url} onChange={(e) => setUrl(e.target.value)} className="w-full bg-[#0d1117] border border-[#30363d] rounded-xl px-5 py-4 focus:outline-none focus:ring-2 focus:ring-green-500/50 transition-all text-lg placeholder:text-[#484f58]" />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-[#8b949e]">Target Region</label>
                  <select value={country} onChange={(e) => setCountry(e.target.value)} className="w-full bg-[#0d1117] border border-[#30363d] rounded-xl px-5 py-4 focus:outline-none focus:ring-2 focus:ring-green-500/50 transition-all text-lg">
                    {COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
                  </select>
                </div>
                <button type="submit" className="w-full bg-white text-[#0d1117] py-5 rounded-xl font-bold text-lg hover:brightness-90 transition-all">Scan Intelligence</button>
              </form>
            </div>
          </div>
        )}

        {step === 'analyzing' && (
          <div className="flex flex-col items-center justify-center py-32 gap-8 text-center">
            <div className="w-20 h-20 border-4 border-green-500/20 border-t-green-500 rounded-full animate-spin"></div>
            <div className="space-y-2">
              <h3 className="text-3xl font-bold text-white">Crawling Domain...</h3>
              <p className="text-[#8b949e]">Analyzing niche authority and linguistic patterns.</p>
            </div>
          </div>
        )}

        {step === 'trends' && analysis && (
          <div className="space-y-12 animate-in slide-in-from-bottom-8 duration-500">
            <div className="bg-[#161b22] border border-[#30363d] p-8 rounded-[1.5rem] flex flex-wrap gap-8 justify-between">
              <div className="space-y-1"><span className="text-xs text-[#8b949e] font-bold uppercase tracking-wider">Primary Niche</span><p className="text-2xl font-bold text-green-400">{analysis.niche}</p></div>
              <div className="space-y-1"><span className="text-xs text-[#8b949e] font-bold uppercase tracking-wider">Detected Language</span><p className="text-2xl font-bold text-white">{analysis.language}</p></div>
              <div className="space-y-1"><span className="text-xs text-[#8b949e] font-bold uppercase tracking-wider">Search Intent</span><p className="text-2xl font-bold text-white capitalize">{analysis.intent}</p></div>
            </div>

            <div className="space-y-6">
              <h3 className="text-3xl font-bold text-white">Explosive Opportunities</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {trends.map((t, idx) => (
                  <div key={idx} onClick={() => generateArticle(t)} className="bg-[#0d1117] border border-[#30363d] p-8 rounded-[1.5rem] cursor-pointer hover:border-green-500/50 transition-all group relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-green-500/5 rounded-full blur-3xl -mr-16 -mt-16 group-hover:bg-green-500/10 transition-all"></div>
                    <div className="flex justify-between items-start mb-6">
                      <span className="bg-green-500/10 text-green-500 text-[10px] px-2 py-1 rounded font-black uppercase">{t.direction}</span>
                      <span className="text-2xl font-bold text-green-400">{t.score}%</span>
                    </div>
                    <h4 className="text-2xl font-bold mb-4 group-hover:text-green-400 transition leading-tight">{t.keyword}</h4>
                    <p className="text-[#8b949e] text-sm leading-relaxed mb-6">{t.context}</p>
                    <div className="flex items-center gap-2 text-white font-bold text-sm">
                      Generate Article <svg className="w-4 h-4 group-hover:translate-x-1 transition" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 'generating' && (
          <div className="flex flex-col items-center justify-center py-32 gap-8 text-center">
            <div className="w-20 h-20 border-4 border-white/5 border-t-white rounded-full animate-spin"></div>
            <div className="space-y-2">
              <h3 className="text-3xl font-bold text-white">Generating SEO Content...</h3>
              <p className="text-[#8b949e]">Drafting 1,200 words of expert insights with authoritative external sources.</p>
            </div>
          </div>
        )}

        {step === 'article' && article && (
          <div className="flex flex-col gap-8 animate-in fade-in duration-700">
            <div className="bg-[#161b22]/95 backdrop-blur-md border border-[#30363d] p-4 rounded-2xl flex flex-wrap gap-4 items-center justify-between sticky top-[4.5rem] z-40 shadow-2xl">
              <div className="flex items-center gap-4">
                <button onClick={() => setStep('trends')} className="text-[#8b949e] hover:text-white flex items-center gap-2 text-sm font-bold transition">
                   <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                   Back
                </button>
                <div className="h-6 w-px bg-[#30363d]"></div>
                <span className="text-xs font-bold text-green-400 uppercase">Article Optimized</span>
              </div>
              <div className="flex flex-wrap gap-3">
                <button onClick={downloadWXR} className="bg-green-500 text-[#0d1117] px-5 py-2.5 rounded-lg text-sm font-bold flex items-center gap-2 hover:brightness-110 transition shadow-lg">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                  WordPress WXR (Import)
                </button>
                <button onClick={copyForWordPress} className="bg-white text-[#0d1117] px-6 py-2.5 rounded-lg text-sm font-bold flex items-center gap-2 hover:brightness-90 transition shadow-lg">
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M12.158 12.786l-2.698 7.84c.806.236 1.657.365 2.54.365 1.047 0 2.05-.176 2.986-.5l-2.828-7.705zm-5.123.011L4.032 4.39C3.125 5.513 2.56 6.94 2.56 8.5c0 1.25.362 2.41 1.002 3.393l3.473.904zm11.332-1.39c0-1.107-.396-1.871-.736-2.438-.453-.736-.878-1.36-1.218-2.154l2.438.396c.623 1.077.986 2.33.986 3.666 0 .543-.06 1.073-.173 1.583-.056-.019-.113-.042-.17-.064-.679-.283-1.127-.989-1.127-.989zm-5.232-1.218l2.67 7.761c.642-.32 1.23-.74 1.742-1.242l-4.412-6.519zm-3.089 0l-3.372 9.479c.99.733 2.185 1.168 3.477 1.168.423 0 .833-.048 1.228-.135L7.046 10.19zm13.111-1.69c0-3.314-2.686-6-6-6-1.571 0-3.003.604-4.08 1.594L12.3 8.356c.453-.057.906-.113 1.218-.113.821 0 1.558.113 2.21.651.566.453.963 1.16.963 2.294 0 .963-.425 2.068-.963 2.72l5.378-1.472c.31-.623.494-1.328.494-2.075z"/></svg>
                  Copy for WordPress
                </button>
                <button onClick={copyForBlogger} className="bg-[#ff5722] text-white px-6 py-2.5 rounded-lg text-sm font-bold flex items-center gap-2 hover:brightness-110 transition shadow-lg">
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M19.167 1.533C21.284 1.533 23 3.25 23 5.367v13.266C23 20.75 21.284 22.467 19.167 22.467H4.833C2.716 22.467 1 20.75 1 18.633V5.367C1 3.25 2.716 1.533 4.833 1.533h14.334zM16.6 11.533a2.333 2.333 0 0 0-2.333 2.334v2.333A2.333 2.333 0 0 0 16.6 18.533h1.867a2.333 2.333 0 0 0 2.333-2.333v-2.333A2.333 2.333 0 0 0 18.467 11.533H16.6zM8.333 5.467a3.467 3.467 0 0 0-3.466 3.466V13.6a3.467 3.467 0 0 0 3.466 3.467h3.867a3.467 3.467 0 0 0 3.467-3.467V8.933a3.467 3.467 0 0 0-3.467-3.466H8.333z"/></svg>
                  Blogger
                </button>
                <button onClick={copyFullHTML} className="bg-slate-700 text-white px-6 py-2.5 rounded-lg text-sm font-bold flex items-center gap-2 hover:brightness-110 transition shadow-lg">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" /></svg>
                  HTML
                </button>
              </div>
            </div>

            <div className="bg-[#0d1117] border border-[#30363d] p-10 rounded-[2rem] shadow-xl space-y-10">
              <div className="flex items-center justify-between border-b border-[#30363d] pb-6">
                 <h3 className="text-2xl font-bold text-white flex items-center gap-3">
                   <div className="w-8 h-8 bg-green-500/10 text-green-500 rounded flex items-center justify-center">
                     <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>
                   </div>
                   RankMath Optimization Settings
                 </h3>
                 <span className="text-xs font-black bg-green-500 text-[#0d1117] px-3 py-1 rounded">SCORE: 100/100</span>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {[
                  { label: "Focus Keyword", value: article.focusKeyword },
                  { label: "SEO Title", value: article.title },
                  { label: "URL Slug", value: article.slug },
                  { label: "Meta Description", value: article.metaDescription }
                ].map((field) => (
                  <div key={field.label} className="group space-y-3">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-black text-[#8b949e] uppercase tracking-widest">{field.label}</label>
                      <button 
                        onClick={() => copyIndividual(field.value, field.label)}
                        className="text-[10px] text-green-500 font-bold hover:underline opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        COPY DATA
                      </button>
                    </div>
                    <div className="bg-[#161b22] border border-[#30363d] p-4 rounded-xl text-sm font-mono text-[#e1e4e8] break-words">
                      {field.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#0d1117] border border-[#30363d] rounded-[2rem] overflow-hidden shadow-2xl">
              <div className="w-full aspect-[21/9] relative group/hero">
                {article.heroImage ? (
                  <>
                    <img src={article.heroImage} alt={article.focusKeyword} className="w-full h-full object-cover" />
                    <button 
                      onClick={() => copyImage(article.heroImage || '', 'Featured image')}
                      className="absolute top-4 right-4 bg-black/60 hover:bg-black/80 p-2 rounded-lg opacity-0 group-hover/hero:opacity-100 transition-all flex items-center gap-2 text-xs font-bold text-white backdrop-blur-md"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" /></svg>
                      Copy Image
                    </button>
                  </>
                ) : (
                  <div className="w-full h-full bg-[#161b22] flex items-center justify-center text-[#484f58]">Hero Image Loading...</div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0d1117] to-transparent pointer-events-none"></div>
                <div className="absolute bottom-10 left-10 right-10 pointer-events-none">
                  <span className="bg-green-500 text-[#0d1117] text-[10px] font-black uppercase px-2 py-1 rounded mb-4 inline-block">Trending Now</span>
                  <h1 className="text-5xl md:text-6xl font-black text-white leading-tight">{article.title}</h1>
                </div>
              </div>

              <div className="p-10 md:p-20">
                <div className={`prose prose-invert max-w-none prose-p:text-[#8b949e] prose-p:text-xl prose-p:leading-relaxed prose-h2:text-4xl prose-h2:text-white prose-h2:font-bold prose-h2:mt-16 prose-h2:mb-8 ${analysis?.langCode === 'ar' ? 'text-right' : 'text-left'}`} dir={analysis?.langCode === 'ar' ? 'rtl' : 'ltr'}>
                  {(() => {
                    const paragraphs = article.content.split('</p>');
                    const mid = Math.floor(paragraphs.length / 2);
                    
                    return (
                      <>
                        <div dangerouslySetInnerHTML={{ __html: paragraphs.slice(0, mid).join('</p>') + '</p>' }} />
                        
                        {article.middleImage && (
                          <figure className="my-16 space-y-4 relative group/mid">
                            <img src={article.middleImage} alt={`${article.focusKeyword} Middle Visual`} className="w-full rounded-[2rem] border border-[#30363d] shadow-2xl" />
                            <button 
                              onClick={() => copyImage(article.middleImage || '', 'Body image')}
                              className="absolute top-4 right-4 bg-black/60 hover:bg-black/80 p-2 rounded-lg opacity-0 group-hover/mid:opacity-100 transition-all flex items-center gap-2 text-xs font-bold text-white backdrop-blur-md"
                            >
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" /></svg>
                              Copy Image
                            </button>
                            <figcaption className="text-center text-xs text-[#484f58] uppercase font-bold tracking-[0.2em]">Contextual visual for {article.focusKeyword}</figcaption>
                          </figure>
                        )}

                        <div dangerouslySetInnerHTML={{ __html: paragraphs.slice(mid).join('</p>') }} />

                        {article.bottomImage && (
                          <figure className="mt-16 space-y-4 relative group/bot">
                            <img src={article.bottomImage} alt={`${article.focusKeyword} Conclusion Visual`} className="w-full rounded-[2rem] border border-[#30363d] shadow-2xl" />
                            <button 
                              onClick={() => copyImage(article.bottomImage || '', 'Concluding image')}
                              className="absolute top-4 right-4 bg-black/60 hover:bg-black/80 p-2 rounded-lg opacity-0 group-hover/bot:opacity-100 transition-all flex items-center gap-2 text-xs font-bold text-white backdrop-blur-md"
                            >
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" /></svg>
                              Copy Image
                            </button>
                            <figcaption className="text-center text-xs text-[#484f58] uppercase font-bold tracking-[0.2em]">Summary insight for {article.focusKeyword}</figcaption>
                          </figure>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="w-full py-16 border-t border-[#30363d] mt-20 flex flex-col items-center gap-6">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 bg-[#30363d] rounded flex items-center justify-center text-xs font-bold text-[#8b949e]">T</div>
          <span className="text-sm font-bold text-[#8b949e]">TrendSEO AI Professional</span>
        </div>
        <div className="flex gap-8 text-xs font-medium text-[#484f58]">
          <a href="#" className="hover:text-white transition">Privacy Policy</a>
          <a href="#" className="hover:text-white transition">Terms of Service</a>
          <a href="#" className="hover:text-white transition">Status</a>
          <a href="#" className="hover:text-white transition">API</a>
        </div>
        <p className="text-[10px] text-[#30363d] font-bold uppercase tracking-[0.3em]">© {new Date().getFullYear()} TrendSEO AI INC. All Rights Reserved.</p>
      </footer>
    </div>
  );
};

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(<App />);
}