import { useState, useEffect } from 'react';
import { Users, FileText, CheckCircle, Clock, Search } from 'lucide-react';
import { cn } from '../../lib/utils';
import { motion } from 'motion/react';

type Lead = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  cityCountry: string;
  investmentBudget: string;
  preferredLocation: string;
  status: string;
  submittedAt: string;
};

export default function AdminDashboard() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    const savedLeads = JSON.parse(localStorage.getItem('elhouma_leads') || '[]');
    setLeads(savedLeads);
  }, []);

  const updateStatus = (id: string, newStatus: string) => {
    const updated = leads.map(l => l.id === id ? { ...l, status: newStatus } : l);
    setLeads(updated);
    localStorage.setItem('elhouma_leads', JSON.stringify(updated));
  };

  const filteredLeads = leads.filter(l => 
    l.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    l.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
    l.cityCountry.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-gray-50 flex font-sans">
      {/* Sidebar */}
      <aside className="w-64 bg-primary text-white hidden md:flex flex-col">
        <div className="p-6 border-b border-white/10">
          <h2 className="font-bold tracking-tight text-xl">ELHOUMA<br /><span className="text-sm font-normal text-white/60 uppercase">Admin Portal</span></h2>
        </div>
        <nav className="p-4 flex-1 space-y-2">
          <a href="#" className="flex items-center gap-3 px-4 py-3 bg-white/10 rounded-lg text-sm font-medium">
            <Users size={18} /> Leads
          </a>
          <a href="/" className="flex items-center gap-3 px-4 py-3 text-white/60 hover:text-white rounded-lg text-sm font-medium transition-colors">
            <Search size={18} /> View Website
          </a>
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-x-hidden">
        <header className="bg-white border-b border-gray-200 px-8 py-5 flex items-center justify-between">
          <h1 className="text-2xl font-bold text-gray-800">Lead Management</h1>
          <div className="flex gap-4">
             <div className="relative">
               <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
               <input 
                 type="text" 
                 value={searchTerm}
                 onChange={(e) => setSearchTerm(e.target.value)}
                 placeholder="Search leads..."
                 className="pl-10 pr-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent w-64 text-sm"
               />
             </div>
          </div>
        </header>

        <div className="p-8">
          {/* Stats */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
                <Users size={24} />
              </div>
              <div>
                <p className="text-sm text-gray-500 font-medium">Total Leads</p>
                <p className="text-2xl font-bold">{leads.length}</p>
              </div>
            </div>
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-yellow-50 text-yellow-600 flex items-center justify-center">
                <Clock size={24} />
              </div>
              <div>
                <p className="text-sm text-gray-500 font-medium">New / Review</p>
                <p className="text-2xl font-bold">{leads.filter(l => ['New', 'In Review'].includes(l.status)).length}</p>
              </div>
            </div>
          </div>

          {/* Table */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50/50 border-b border-gray-100 text-sm font-medium text-gray-500 uppercase tracking-wider">
                    <th className="p-4">Applicant</th>
                    <th className="p-4">Contact</th>
                    <th className="p-4">Location / Area</th>
                    <th className="p-4">Investment</th>
                    <th className="p-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredLeads.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-gray-500">
                        {leads.length === 0 ? "No applications received yet. Check the live site and submit a test!" : "No matches found."}
                      </td>
                    </tr>
                  ) : (
                    filteredLeads.map((lead) => (
                      <motion.tr 
                        key={lead.id}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="hover:bg-gray-50/50 transition-colors"
                      >
                        <td className="p-4">
                          <p className="font-bold text-gray-800">{lead.fullName}</p>
                          <p className="text-xs text-gray-400">{new Date(lead.submittedAt).toLocaleDateString()}</p>
                        </td>
                        <td className="p-4">
                          <p className="text-sm text-gray-600">{lead.email}</p>
                          <p className="text-sm text-gray-600">{lead.phone}</p>
                        </td>
                        <td className="p-4">
                          <p className="text-sm font-medium text-gray-800">{lead.cityCountry}</p>
                          <p className="text-xs text-gray-500 pr-2 max-w-[200px] truncate">{lead.preferredLocation || 'Any'}</p>
                        </td>
                        <td className="p-4 text-sm text-gray-600">
                           {lead.investmentBudget}
                        </td>
                        <td className="p-4">
                           <select 
                             value={lead.status}
                             onChange={(e) => updateStatus(lead.id, e.target.value)}
                             className={cn(
                               "text-sm font-medium px-3 py-1.5 rounded-full border border-transparent outline-none cursor-pointer focus:ring-2",
                               lead.status === 'New' && "bg-blue-50 text-blue-700",
                               lead.status === 'In Review' && "bg-yellow-50 text-yellow-700",
                               lead.status === 'Contacted' && "bg-purple-50 text-purple-700",
                               lead.status === 'Qualified' && "bg-green-50 text-green-700",
                               lead.status === 'Rejected' && "bg-red-50 text-red-700",
                             )}
                           >
                              <option value="New">New</option>
                              <option value="In Review">In Review</option>
                              <option value="Contacted">Contacted</option>
                              <option value="Qualified">Qualified</option>
                              <option value="Rejected">Rejected</option>
                           </select>
                        </td>
                      </motion.tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
