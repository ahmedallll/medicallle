import { ArrowRight, CheckCircle2, DollarSign, Store, TrendingUp, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';

export default function Opportunity() {
  return (
    <div className="w-full">
      {/* Hero */}
      <section className="pt-32 pb-20 bg-primary text-white text-center px-4">
        <h1 className="text-4xl md:text-6xl font-display font-bold mb-6">Own a Franchise With the Support of a Growing Network</h1>
        <p className="text-xl text-white/80 max-w-2xl mx-auto mb-10 leading-relaxed">
          Discover a business model built on proven systems, continuous training, and market-tested strategies.
        </p>
        <Link 
          to="/apply" 
          className="inline-flex items-center gap-2 px-8 py-4 bg-accent hover:bg-accent-hover text-white font-bold rounded-full transition-transform active:scale-95 shadow-lg"
        >
          Request Franchise Details <ArrowRight size={20} />
        </Link>
      </section>

      {/* Model Overview */}
      <section className="py-24 bg-bg-light">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
           <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
             <div>
               <h2 className="text-3xl font-display font-bold text-primary mb-6">The Business Model</h2>
               <p className="text-gray-600 mb-6 leading-relaxed text-lg">
                 The ELHOUMA FRANCHISE NETWORK operates on a high-efficiency retail and service model designed for maximum throughput and customer satisfaction.
               </p>
               <div className="space-y-6">
                 {[
                   { icon: Store, title: "Optimized Footprint", desc: "Designed for high-traffic areas with efficient space utilization." },
                   { icon: TrendingUp, title: "High Demand Market", desc: "Positioned in a growing sector with proven, recurring customer needs." },
                   { icon: DollarSign, title: "Structured Financials", desc: "Clear unit economics, supply chain advantages, and predictable operating costs." }
                 ].map((item, i) => (
                   <div key={i} className="flex gap-4">
                     <div className="w-12 h-12 rounded-full bg-white shadow flex items-center justify-center shrink-0 text-accent">
                       <item.icon size={24} />
                     </div>
                     <div>
                       <h4 className="font-bold text-primary mb-1">{item.title}</h4>
                       <p className="text-gray-600 text-sm">{item.desc}</p>
                     </div>
                   </div>
                 ))}
               </div>
             </div>
             <div>
                <img 
                  src="https://images.unsplash.com/photo-1556761175-4b46a572b786?q=80&w=2574&auto=format&fit=crop" 
                  alt="Business Model" 
                  className="rounded-3xl shadow-xl w-full h-[500px] object-cover"
                />
             </div>
           </div>
        </div>
      </section>
      
      {/* What Franchisees Receive */}
      <section className="py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-3xl font-display font-bold text-primary mb-16">What You Receive As a Partner</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-left">
            {[
              "Complete Operations Manuals",
              "Location Selection & Lease Guidance",
              "Store Design & Architecture Plans",
              "Comprehensive Pre-Opening Training",
              "Grand Opening Marketing Support",
              "Proprietary Technology & POS Setup",
              "Continuous Vendor Supply Chain Access",
              "Ongoing Field Support & Audits",
              "National Brand Marketing Campaigns"
            ].map((item, i) => (
              <div key={i} className="flex items-start gap-4 p-6 rounded-2xl bg-gray-50 border border-gray-100">
                <CheckCircle2 className="text-accent shrink-0 mt-0.5" size={20} />
                <span className="font-medium text-gray-800">{item}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Ideal Partner */}
      <section className="py-24 bg-primary text-white text-center">
        <div className="max-w-4xl mx-auto px-4">
          <Users size={48} className="mx-auto mb-6 text-accent" />
          <h2 className="text-3xl font-display font-bold mb-8">The Ideal Franchise Partner</h2>
          <p className="text-lg text-white/80 mb-12">
            We are looking for driven, business-minded individuals who are ready to follow a proven system, possess strong leadership skills, and are financially prepared for long-term growth.
          </p>
          <Link 
            to="/apply" 
            className="inline-flex items-center gap-2 px-8 py-4 bg-white text-primary font-bold rounded-full transition-transform active:scale-95 hover:bg-gray-100"
          >
            Start Your Application <ArrowRight size={20} />
          </Link>
        </div>
      </section>
    </div>
  );
}
