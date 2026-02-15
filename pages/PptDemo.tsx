import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Play,
  Pause,
  Users,
  Sparkles,
  BrainCircuit,
  Radar,
  FileText,
  ShieldCheck,
  TrendingUp,
  Lightbulb,
} from 'lucide-react';

type SlideId =
  | 'opening'
  | 'team'
  | 'what'
  | 'pain'
  | 'engine'
  | 'insight'
  | 'agent'
  | 'execute'
  | 'report'
  | 'innovation'
  | 'scenes'
  | 'business'
  | 'ending';

interface Slide {
  id: SlideId;
  page: string;
  title: string;
  subtitle?: string;
}

const slides: Slide[] = [
  { id: 'opening', page: '1', title: '开场视频', subtitle: '30秒价值预告' },
  { id: 'team', page: '1.5', title: '团队介绍', subtitle: '跨学科协作团队' },
  { id: 'what', page: '2', title: '一张图讲懂我们做什么' },
  { id: 'pain', page: '3', title: '问题与痛点' },
  { id: 'engine', page: '4', title: '解决方案：四层引擎' },
  { id: 'insight', page: '5', title: '核心功能一：实时洞察' },
  { id: 'agent', page: '6', title: '核心功能二：智能助手' },
  { id: 'execute', page: '7', title: '核心功能三：AI执行' },
  { id: 'report', page: '8', title: '核心功能四：报告生成' },
  { id: 'innovation', page: '9', title: '技术创新' },
  { id: 'scenes', page: '10', title: '应用场景' },
  { id: 'business', page: '11', title: '商业价值' },
  { id: 'ending', page: '12', title: '结束页' },
];

const openingVideoSrc = '/docs/MUSE%20Engine.mov';

function PptDemo() {
  const [index, setIndex] = useState(0);
  const [isVideoPlaying, setIsVideoPlaying] = useState(true);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const current = slides[index];
  const progress = useMemo(() => Math.round(((index + 1) / slides.length) * 100), [index]);

  useEffect(() => {
    const onKeydown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        setIndex((v) => Math.min(slides.length - 1, v + 1));
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        setIndex((v) => Math.max(0, v - 1));
      }
      if (e.key.toLowerCase() === 'home') {
        setIndex(0);
      }
      if (e.key.toLowerCase() === 'end') {
        setIndex(slides.length - 1);
      }
      if (e.key === 'Escape') {
        window.history.back();
      }
    };
    window.addEventListener('keydown', onKeydown);
    return () => window.removeEventListener('keydown', onKeydown);
  }, []);

  useEffect(() => {
    if (current.id !== 'opening') {
      const v = videoRef.current;
      if (v) v.pause();
      setIsVideoPlaying(false);
    }
  }, [current.id]);

  const goPrev = () => setIndex((v) => Math.max(0, v - 1));
  const goNext = () => setIndex((v) => Math.min(slides.length - 1, v + 1));

  const renderSlide = () => {
    switch (current.id) {
      case 'opening':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-bg-glow" />
            <div className="ppt-video-wrap ppt-fade-up">
              <video
                ref={videoRef}
                className="ppt-video"
                src={openingVideoSrc}
                autoPlay
                muted
                loop
                playsInline
                onPlay={() => setIsVideoPlaying(true)}
                onPause={() => setIsVideoPlaying(false)}
              />
              <button
                onClick={() => {
                  const v = videoRef.current;
                  if (!v) return;
                  if (v.paused) {
                    v.play().catch(() => undefined);
                  } else {
                    v.pause();
                  }
                }}
                className="ppt-video-ctl"
              >
                {isVideoPlaying ? <Pause size={16} /> : <Play size={16} />}
                <span>{isVideoPlaying ? '暂停' : '播放'}</span>
              </button>
            </div>
            <div className="ppt-headline ppt-enter">
              <p className="ppt-kicker">Muse Engine · 三创大赛演示</p>
              <h1>让投资研究 更智能 更清晰 更可控</h1>
            </div>
          </div>
        );

      case 'team':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-title-block ppt-fade-up">
              <p className="ppt-kicker"><Users size={16} /> 团队介绍</p>
              <h2>跨学科协作，做出可落地的智能投研系统</h2>
            </div>
            <div className="ppt-grid-3">
              {[
                ['产品与投研', '负责业务场景定义、报告模板、路演叙事。'],
                ['AI与数据', '负责 LLM 能力、新闻与行情链路、建议生成。'],
                ['前端与体验', '负责核心界面、流式交互、演示页与稳定性。'],
              ].map((item, i) => (
                <div key={item[0]} className="ppt-card ppt-fade-up" style={{ animationDelay: `${i * 120}ms` }}>
                  <h3>{item[0]}</h3>
                  <p>{item[1]}</p>
                </div>
              ))}
            </div>
          </div>
        );

      case 'what':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-title-block ppt-fade-up">
              <p className="ppt-kicker"><Sparkles size={16} /> 一张图讲懂我们做什么</p>
              <h2>从分散到集中，从混乱到清晰，从判断到执行</h2>
            </div>
            <div className="ppt-two-col">
              <div className="ppt-card muted ppt-fade-up">
                <h3>传统投研流程</h3>
                <p>多个标签页、Excel、终端来回切换</p>
                <div className="ppt-tags">
                  <span>Bloomberg</span><span>Excel</span><span>Twitter</span><span>手工判断</span>
                </div>
              </div>
              <div className="ppt-evolved">Evolved</div>
              <div className="ppt-card blue ppt-fade-up" style={{ animationDelay: '120ms' }}>
                <h3>Muse Engine</h3>
                <p>一个窗口完成：AI对话 + 策略表 + 执行留痕</p>
                <img src="/docs/screenshots/06-agent.png" alt="agent" className="ppt-shot" />
              </div>
            </div>
          </div>
        );

      case 'pain':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-title-block ppt-fade-up">
              <h2>问题（痛点）</h2>
            </div>
            <div className="ppt-grid-3">
              {[
                ['痛点 1：信息碎片化', '行情在Bloomberg，新闻在Twitter，分析在自己的脑子里'],
                ['痛点 2：响应滞后', '市场变化只需1秒，你的决策需要？'],
                ['痛点 3：执行盲区', 'AI给了一堆建议，然后呢？'],
              ].map((item, i) => (
                <div key={item[0]} className="ppt-card lineart ppt-fade-up" style={{ animationDelay: `${i * 130}ms` }}>
                  <h3>{item[0]}</h3>
                  <p>{item[1]}</p>
                </div>
              ))}
            </div>
          </div>
        );

      case 'engine':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-title-block ppt-fade-up">
              <h2>解决方案（四层引擎）</h2>
            </div>
            <div className="ppt-stack">
              {[
                ['Layer 4: 执行层', 'AI智能接管 + 审计日志'],
                ['Layer 3: Agent层', '流式推理 + 结构化建议'],
                ['Layer 2: 洞察层', 'LLM线索链条'],
                ['Layer 1: 数据层', '持仓 + 行情 + 新闻(30天缓存)'],
              ].map((row, i) => (
                <div key={row[0]} className="ppt-stack-row ppt-fade-up" style={{ animationDelay: `${i * 120}ms` }}>
                  <strong>{row[0]}</strong>
                  <span>{row[1]}</span>
                </div>
              ))}
            </div>
            <p className="ppt-footnote">从信号到执行，完整闭环，不留盲区</p>
          </div>
        );

      case 'insight':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-title-block ppt-fade-up">
              <p className="ppt-kicker"><Radar size={16} /> 核心功能一</p>
              <h2>实时洞察：证据 → 影响 → 动作</h2>
            </div>
            <div className="ppt-two-col content">
              <div className="ppt-card slim">
                <h3>新闻流</h3>
                <img src="/docs/screenshots/03-financial-board.png" alt="news" className="ppt-shot" />
              </div>
              <div className="ppt-card slim blue">
                <h3>洞察链条</h3>
                <p>“Apple下跌5%”</p>
                <p>↓ 证据</p>
                <p>“AI恐慌导致科技股抛压”</p>
                <p>↓ 影响</p>
                <p>“建议降低AAPL仓位至15%”</p>
                <p>↓ 动作</p>
              </div>
            </div>
          </div>
        );

      case 'agent':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-title-block ppt-fade-up">
              <p className="ppt-kicker"><BrainCircuit size={16} /> 核心功能二</p>
              <h2>智能助手：可见思考、可执行建议</h2>
            </div>
            <div className="ppt-two-col content">
              <div className="ppt-card slim">
                <img src="/docs/screenshots/06-agent.png" alt="assistant" className="ppt-shot" />
              </div>
              <div className="ppt-card slim blue">
                <h3>你：分析当前持仓风险</h3>
                {[
                  '正在拉取实时行情...',
                  '正在分析30日波动...',
                  '正在评估行业集中度...',
                  '正在匹配相关新闻...',
                ].map((line, i) => (
                  <p key={line} className="ppt-think-line" style={{ animationDelay: `${i * 180}ms` }}>✓ {line}</p>
                ))}
                <p className="ppt-reply">组合集中度过高，TSM占35%，建议减持至20%，增持SPY至12%</p>
                <div className="ppt-actions"><span>[执行]</span><span>[重新生成]</span></div>
              </div>
            </div>
          </div>
        );

      case 'execute':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-title-block ppt-fade-up">
              <p className="ppt-kicker"><ShieldCheck size={16} /> 核心功能三</p>
              <h2>AI执行：可追溯、可审计、可复盘</h2>
            </div>
            <div className="ppt-card ppt-fade-up">
              <div className="ppt-compare">
                <div><h3>执行前</h3><p>TSM 35%</p><p>AAPL 18%</p><p>SPY 1%</p></div>
                <div className="ppt-arrow">→</div>
                <div><h3>执行后</h3><p>TSM 20%</p><p>AAPL 18%</p><p>SPY 12%</p></div>
              </div>
              <img src="/docs/screenshots/09-ops-logs.png" alt="logs" className="ppt-shot" />
            </div>
          </div>
        );

      case 'report':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-title-block ppt-fade-up">
              <p className="ppt-kicker"><FileText size={16} /> 核心功能四</p>
              <h2>深度投研报告一键生成</h2>
            </div>
            <div className="ppt-two-col content">
              <div className="ppt-card slim">
                <h3>[████████░░] 80%</h3>
                <p>1. ✓ 数据收集</p>
                <p>2. ✓ 风险分析</p>
                <p>3. ✓ 新闻关联</p>
                <p>4. ✓ 策略建议</p>
                <p>5. ⏳ 报告生成中...</p>
                <p className="ppt-footnote">发送至邮箱 → myki.jim@gmail.com</p>
              </div>
              <div className="ppt-card slim blue">
                <img src="/docs/screenshots/08-reports.png" alt="report" className="ppt-shot" />
              </div>
            </div>
          </div>
        );

      case 'innovation':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-title-block ppt-fade-up">
              <p className="ppt-kicker"><Lightbulb size={16} /> 技术创新</p>
              <h2>三项关键创新</h2>
            </div>
            <div className="ppt-grid-3">
              {[
                ['创新 1：流式推理', '进度流 | 思考流 | 正文流'],
                ['创新 2：组件化演示', '复用业务组件，所见即所得'],
                ['创新 3：本地优先架构', '数据不出浏览器，离线可用'],
              ].map((it, i) => (
                <div key={it[0]} className="ppt-card blue ppt-fade-up" style={{ animationDelay: `${i * 140}ms` }}>
                  <h3>{it[0]}</h3>
                  <p>{it[1]}</p>
                </div>
              ))}
            </div>
          </div>
        );

      case 'scenes':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-title-block ppt-fade-up">
              <h2>应用场景</h2>
            </div>
            <div className="ppt-grid-3">
              {[
                ['场景 1：个人投资者', '每天早晨打开Muse，看一眼AI建议，比看10份研报更有用'],
                ['场景 2：投资团队', '统一数据源，AI建议作为决策参考，提高协同效率'],
                ['场景 3：金融教育', '学生可完整看到AI推理过程，理解现代投研方法'],
              ].map((it, i) => (
                <div key={it[0]} className="ppt-card lineart ppt-fade-up" style={{ animationDelay: `${i * 120}ms` }}>
                  <h3>{it[0]}</h3>
                  <p>{it[1]}</p>
                </div>
              ))}
            </div>
          </div>
        );

      case 'business':
        return (
          <div className="ppt-apple-slide">
            <div className="ppt-title-block ppt-fade-up">
              <p className="ppt-kicker"><TrendingUp size={16} /> 商业价值</p>
              <h2>创业价值路径</h2>
            </div>
            <div className="ppt-grid-3">
              <div className="ppt-card blue"><h3>短期：SaaS订阅</h3><p>个人版 $9.9/月 | 团队版 $49/月</p></div>
              <div className="ppt-card blue"><h3>中期：企业定制</h3><p>券商/资管公司私有化部署</p></div>
              <div className="ppt-card blue"><h3>长期：数据飞轮</h3><p>用户行为 → 知识图谱 → 模型优化</p></div>
            </div>
          </div>
        );

      case 'ending':
        return (
          <div className="ppt-apple-slide ending">
            <div className="ppt-ending-logo ppt-enter">Muse Engine</div>
            <p className="ppt-ending-text ppt-fade-up">让投资研究 更智能 更清晰 更可控</p>
            <p className="ppt-ending-contact ppt-fade-up" style={{ animationDelay: '240ms' }}>
              联系方式：myki.jim@gmail.com
            </p>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="ppt-apple-root">
      <div className="ppt-bg-layer" />

      <header className="ppt-topbar">
        <div>
          <p className="ppt-brand">Muse Engine</p>
          <p className="ppt-sub">Apple Style Pitch Deck</p>
        </div>
        <div className="ppt-progress-wrap">
          <span>{current.page} / 12</span>
          <div className="ppt-progress">
            <div className="ppt-progress-bar" style={{ width: `${progress}%` }} />
          </div>
        </div>
      </header>

      <main className="ppt-stage" key={current.id}>
        {renderSlide()}
      </main>

      <footer className="ppt-nav">
        <button onClick={goPrev} disabled={index === 0} className="ppt-nav-btn">
          <ArrowLeft size={16} /> 上一页
        </button>
        <div className="ppt-dots">
          {slides.map((s, i) => (
            <button
              key={s.id}
              className={`ppt-dot ${i === index ? 'active' : ''}`}
              title={`第 ${s.page} 页`}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
        <button onClick={goNext} disabled={index === slides.length - 1} className="ppt-nav-btn">
          下一页 <ArrowRight size={16} />
        </button>
      </footer>
    </div>
  );
}

export default PptDemo;
