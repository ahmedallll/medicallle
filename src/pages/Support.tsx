import { ArrowRight, Settings, Users, LineChart, Cpu, Lightbulb, UserCheck } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function Support() {
  return (
    <div className="w-full">
      <section className="pt-32 pb-20 bg-primary text-white text-center px-4">
        <h1 className="text-4xl md:text-6xl font-display font-bold mb-6">You Are Not Starting Alone</h1>
        <p className="text-xl text-white/80 max-w-2xl mx-auto leading-relaxed mb-8">
          ELHOUMA provides franchise partners with the robust structure, tools, and ongoing guidance needed for absolute success.
        </p>
      </section>

      <section className="py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
           <div className="text-center mb-16">
             <h2 className="text-3xl font-display font-bold text-primary mb-6">Comprehensive Support Ecosystem</h2>
             <p className="text-gray-600 max-w-2xl mx-auto text-lg leading-relaxed">
               We've developed a 360-degree support platform to ensure you have answers and resources exactly when you need them.
             </p>
           </div>
           
           <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
             {[
               { icon: Settings, title: "Operational Infrastructure", desc: "Detailed manuals, standardized procedures, and ongoing audits to maintain high quality and efficiency." },
               { icon: Users, title: "Staff Training Programs", desc: "Comprehensive onboarding for your team, from customer service protocols to management leadership." },
               { icon: LineChart, title: "Marketing & Growth", desc: "National brand campaigns, local marketing playbooks, and digital asset libraries at your fingertips." },
               { icon: Cpu, title: "Proprietary Technology", desc: "Integrated POS systems, inventory management software, and real-time performance dashboards." },
               { icon: Lightbulb, title: "Continuous Innovation", desc: "Access to new service rollouts, R&D improvements, and updated business strategies." },
               { icon: UserCheck, title: "Dedicated Field Consultant", desc: "A personal liaison to help troubleshoot local issues and optimize your business performance." }
             ].map((feature, i) => (
               <div key={i} className="bg-bg-light p-8 rounded-3xl border border-gray-100 hover:border-accent transition-colors">
                 <feature.icon size={36} className="text-accent mb-6" />
                 <h3 className="text-xl font-bold text-primary mb-4">{feature.title}</h3>
                 <p className="text-gray-600 leading-relaxed">{feature.desc}</p>
               </div>
             ))}
           </div>
        </div>
      </section>

      <section className="py-24 bg-bg-light border-t border-gray-100 text-center">
        <div className="max-w-4xl mx-auto px-4">
          <h2 className="text-3xl font-display font-bold text-primary mb-8">Ready to Leverage Our Experience?</h2>
          <p className="text-lg text-gray-600 mb-10 leading-relaxed">
            By joining the ELHOUMA Franchise Network, you tap into thousands of hours of operational testing and refinement. Why build from scratch when you can build on a proven foundation?
          </p>
          <Link 
            to="/apply" 
            className="inline-flex items-center gap-2 px-10 py-5 bg-primary hover:bg-primary-light text-white text-lg font-bold rounded-full transition-transform active:scale-95 shadow-xl"
          >
            Apply to Become a Partner <ArrowRight size={24} />
          </Link>
        </div>
      </section>
    </div>
  );
}
