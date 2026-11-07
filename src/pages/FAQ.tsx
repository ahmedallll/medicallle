import React, { useState } from 'react';
import { ChevronDown, Plus, Minus } from 'lucide-react';
import { cn } from '../lib/utils';
import { Link } from 'react-router-dom';

export default function FAQ() {
  const categories = [
    {
      title: "Franchise Application",
      questions: [
        { q: "How do I apply?", a: "Simply click the 'Apply Now' button in the navigation bar and fill out our initial interest form. It takes less than 3 minutes." },
        { q: "What happens after I apply?", a: "Our development team reviews your application within 48 hours. If qualified, we will invite you to a brief Discovery Call." },
        { q: "How long does the process take?", a: "From initial application to signing the agreement, the process typically takes 30 to 60 days depending on document review times." }
      ]
    },
    {
      title: "Investment & Requirements",
      questions: [
        { q: "What is the required investment?", a: "The total initial investment varies by location size and region, but typically ranges between $150,000 to $450,000. Detailed breakdowns are provided in the FDD." },
        { q: "Are there ongoing fees?", a: "Yes, franchisees pay a standard royalty fee (percentage of gross sales) and a marketing fund contribution to support national advertising." },
        { q: "Do I need previous experience?", a: "While business or management experience is highly preferred, direct industry experience is not required. Our comprehensive training covers all operational aspects." }
      ]
    },
    {
      title: "Operations & Support",
      questions: [
        { q: "Will training be provided?", a: "Absolutely. You will undergo an intensive multi-week training program covering everything from hiring to daily operations, plus on-site launch support." },
        { q: "Can I choose my location?", a: "Yes, you can propose locations within available territories. All locations must pass our rigorous site evaluation and approval process." },
        { q: "What support is included?", a: "You receive ongoing operational audits, marketing materials, supply chain access, proprietary software, and a dedicated field consultant." }
      ]
    }
  ];

  return (
    <div className="w-full bg-white pb-24">
      <section className="pt-32 pb-20 bg-primary text-white text-center px-4">
        <h1 className="text-4xl md:text-6xl font-display font-bold mb-6">Frequently Asked Questions</h1>
        <p className="text-xl text-white/80 max-w-2xl mx-auto">
          Find answers to common questions about joining the ELHOUMA Franchise Network.
        </p>
      </section>

      <div className="max-w-4xl mx-auto px-4 mt-16 space-y-16">
        {categories.map((category, catIndex) => (
          <div key={catIndex}>
            <h2 className="text-2xl font-bold text-primary mb-8 border-b pb-4">{category.title}</h2>
            <div className="space-y-4">
              {category.questions.map((faq, i) => (
                 <FAQItem key={i} question={faq.q} answer={faq.a} />
              ))}
            </div>
          </div>
        ))}

        <div className="bg-bg-light p-10 rounded-3xl text-center mt-20 border border-gray-100">
          <h3 className="text-2xl font-bold text-primary mb-4">Still have questions?</h3>
          <p className="text-gray-600 mb-8 max-w-xl mx-auto">Our franchise sales team is ready to provide all the information you need to make an informed decision.</p>
          <Link to="/apply" className="px-8 py-4 bg-accent hover:bg-accent-hover text-white font-bold rounded-full transition-transform active:scale-95 inline-block">
            Apply Now to Start a Conversation
          </Link>
        </div>
      </div>
    </div>
  );
}

function FAQItem({ question, answer }: { question: string, answer: string }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="border border-gray-200 rounded-2xl overflow-hidden hover:border-accent/30 transition-colors">
      <button 
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-6 py-5 flex items-center justify-between bg-white text-left focus:outline-none"
      >
        <span className="font-semibold text-lg text-primary pr-8">{question}</span>
        <span className="shrink-0 text-accent">
           {isOpen ? <Minus size={20} /> : <Plus size={20} />}
        </span>
      </button>
      
      <div 
        className={cn(
          "px-6 text-gray-600 leading-relaxed transition-all duration-300 ease-in-out overflow-hidden bg-gray-50",
          isOpen ? "max-h-96 py-5 border-t border-gray-100/50" : "max-h-0 py-0"
        )}
      >
        {answer}
      </div>
    </div>
  );
}
