import { ArrowRight, FileText, PhoneCall, Building2, GraduationCap, PartyPopper } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function Process() {
  const steps = [
    { icon: FileText, title: "1. Submit Initial Interest", desc: "Fill out the franchise application form with your details and investment capabilities." },
    { icon: PhoneCall, title: "2. Discovery Call", desc: "Our franchise development team will reach out to discuss your goals and explain the network structure." },
    { icon: FileText, title: "3. Franchise Information Package", desc: "Receive detailed documents outlining the financial requirements, legal obligations, and operational model." },
    { icon: Building2, title: "4. Location & Financial Evaluation", desc: "We collaboratively assess your proposed territory and verify your financial readiness." },
    { icon: FileText, title: "5. Agreement Process", desc: "Formal review and signing of the Franchise Disclosure Document (FDD) and Franchise Agreement." },
    { icon: GraduationCap, title: "6. Training & Setup", desc: "Complete our comprehensive onboarding program covering operations, hiring, marketing, and standards." },
    { icon: PartyPopper, title: "7. Launch", desc: "Open your doors with the help of our dedicated launch support field team." },
  ];

  return (
    <div className="w-full bg-bg-light min-h-screen">
      <section className="pt-32 pb-20 bg-primary text-white text-center px-4">
        <h1 className="text-4xl md:text-6xl font-display font-bold mb-6">The Path to Ownership</h1>
        <p className="text-xl text-white/80 max-w-2xl mx-auto leading-relaxed">
          A clear, structured timeline from your first inquiry to your opening day.
        </p>
      </section>

      <section className="py-24">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <div className="space-y-8">
            {steps.map((step, i) => (
              <div key={i} className="flex flex-col sm:flex-row gap-6 items-start bg-white p-8 rounded-3xl shadow-sm border border-gray-100 relative group">
                 {/* Connection line */}
                 {i !== steps.length - 1 && (
                   <div className="hidden sm:block absolute left-[3.25rem] top-[5.5rem] bottom-[-2rem] w-0.5 bg-gray-100 z-0" />
                 )}
                 <div className="w-16 h-16 shrink-0 rounded-full bg-primary text-accent flex items-center justify-center z-10 shadow-lg group-hover:scale-110 transition-transform">
                   <step.icon size={28} />
                 </div>
                 <div className="pt-2">
                   <h3 className="text-2xl font-bold text-primary mb-3">{step.title}</h3>
                   <p className="text-gray-600 text-lg leading-relaxed">{step.desc}</p>
                   
                   {/* Intermittent CTA */}
                   {i === 2 && (
                     <div className="mt-8 mb-4">
                        <Link to="/apply" className="text-accent font-semibold flex items-center gap-2 hover:underline">
                          Ready to start Step 1? Apply Now <ArrowRight size={16} />
                        </Link>
                     </div>
                   )}
                 </div>
              </div>
            ))}
          </div>

          <div className="mt-20 text-center">
             <Link 
                to="/apply" 
                className="inline-flex items-center gap-2 px-10 py-5 bg-primary hover:bg-primary-light text-white text-lg font-bold rounded-full transition-transform active:scale-95 shadow-xl"
              >
                Begin the Process Today <ArrowRight size={24} />
              </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
