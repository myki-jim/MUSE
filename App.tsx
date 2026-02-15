import React, { useEffect } from 'react';
import { HashRouter as Router, Routes, Route, NavLink, useLocation } from 'react-router-dom';
import { LayoutDashboard, LineChart, BrainCircuit, Bell, FileText, Activity, Search, Bell as BellIcon, Settings, User, Star, Briefcase, ScrollText } from 'lucide-react';
import Overview from './pages/Overview';
import Insights from './pages/Insights';
import Agent from './pages/Agent';
import Alerts from './pages/Alerts';
import Reports from './pages/Reports';
import FinancialBoard from './pages/FinancialBoard';
import Watchlist from './pages/Watchlist';
import Portfolio from './pages/Portfolio';
import OperationLogs from './pages/OperationLogs';
import PptDemo from './pages/PptDemo';
import { startGlobalEngine, stopGlobalEngine } from './services/globalEngine';

const SidebarItem = ({ to, icon: Icon, label }: { to: string; icon: any; label: string }) => (
  <NavLink
    to={to}
    className={({ isActive }) =>
      `flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 ${
        isActive
          ? 'bg-primary text-white shadow-lg shadow-primary/30'
          : 'text-slate-400 hover:text-white hover:bg-white/5'
      }`
    }
  >
    <Icon size={20} />
    <span className="text-sm font-medium">{label}</span>
  </NavLink>
);

const Layout = ({ children }: { children?: React.ReactNode }) => {
  const location = useLocation();
  const isPptMode = location.pathname === '/ppt';
  const getPageTitle = () => {
    switch (location.pathname) {
      case '/': return '控制中心';
      case '/portfolio': return '我的持仓';
      case '/financial-board': return '金融看板';
      case '/watchlist': return '自选板块';
      case '/insights': return '实时洞察';
      case '/agent': return '投资助手';
      case '/alerts': return '风险预警';
      case '/reports': return '报告配置';
      case '/ops-logs': return '操作日志';
      default: return 'Muse Engine';
    }
  };

  if (isPptMode) {
    return <div className="h-screen w-screen overflow-hidden bg-background text-slate-100">{children}</div>;
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background text-slate-100">
      {/* Sidebar */}
      <aside className="w-64 bg-slate-900 border-r border-slate-800 flex flex-col z-20">
        <div className="p-6 flex items-center gap-3">
          <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center shadow-lg shadow-primary/20">
            <Activity className="text-white" size={20} />
          </div>
          <div>
            <h1 className="text-white text-base font-bold leading-none">Muse Engine</h1>
            <p className="text-slate-400 text-xs mt-1">Alpha Dashboard</p>
          </div>
        </div>

        <nav className="flex-1 px-4 py-4 space-y-1">
          <SidebarItem to="/" icon={LayoutDashboard} label="总览" />
          <SidebarItem to="/portfolio" icon={Briefcase} label="我的持仓" />
          <SidebarItem to="/financial-board" icon={LineChart} label="金融看板" />
          <SidebarItem to="/watchlist" icon={Star} label="自选板块" />
          <SidebarItem to="/insights" icon={Activity} label="实时洞察" />
          <SidebarItem to="/agent" icon={BrainCircuit} label="智能助手" />
          <SidebarItem to="/alerts" icon={Bell} label="预警中心" />
          <SidebarItem to="/reports" icon={FileText} label="报告生成" />
          <SidebarItem to="/ops-logs" icon={ScrollText} label="操作日志" />
        </nav>

        <div className="p-4 mt-auto space-y-3 border-t border-slate-800">
          <button className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-white text-sm font-bold py-2.5 rounded-lg transition-all border border-slate-700">
            <Settings size={16} />
            <span>设置</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden relative">
        {/* Top Header */}
        <header className="h-16 border-b border-slate-800 bg-slate-900/50 backdrop-blur-md px-8 flex items-center justify-between z-10">
          <div className="flex items-center gap-4 flex-1 max-w-xl">
            <h2 className="text-xl font-bold text-white tracking-tight">{getPageTitle()}</h2>
          </div>
          
          <div className="flex items-center gap-6">
             <div className="relative w-64 hidden md:block">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} />
                <input 
                  className="w-full bg-slate-800 border-none rounded-lg pl-10 pr-4 py-2 text-sm text-white focus:ring-2 focus:ring-primary placeholder:text-slate-500 outline-none transition-all" 
                  placeholder="全局搜索 (CMD+K)" 
                  type="text"
                />
            </div>
            <div className="h-6 w-px bg-slate-800 hidden md:block"></div>
            <button className="relative text-slate-400 hover:text-white transition-colors">
              <BellIcon size={20} />
              <span className="absolute top-0 right-0 w-2 h-2 bg-danger rounded-full ring-2 ring-slate-900"></span>
            </button>
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary to-purple-600 border-2 border-slate-700 flex items-center justify-center cursor-pointer hover:border-white transition-colors">
               <User size={16} className="text-white" />
            </div>
          </div>
        </header>

        {/* Page Content */}
        <div className="flex-1 overflow-y-auto p-6 scroll-smooth">
          {children}
        </div>
      </main>
    </div>
  );
};

const App = () => {
  useEffect(() => {
    startGlobalEngine();
    return () => stopGlobalEngine();
  }, []);

  return (
    <Router>
      <Layout>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/portfolio" element={<Portfolio />} />
          <Route path="/financial-board" element={<FinancialBoard />} />
          <Route path="/watchlist" element={<Watchlist />} />
          <Route path="/insights" element={<Insights />} />
          <Route path="/agent" element={<Agent />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/ops-logs" element={<OperationLogs />} />
          <Route path="/ppt" element={<PptDemo />} />
        </Routes>
      </Layout>
    </Router>
  );
};

export default App;
