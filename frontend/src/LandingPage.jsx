import React, { useState, useEffect, useRef } from 'react';
import './landing-page.css';

/**
 * LandingPage - Premium Dark Cinematic 3D Experience
 *
 * Shows an immersive landing page with:
 * - Sophisticated cinematic environments using CSS perspective transforms
 * - Restrained lime, white and slate accent colors
 * - Beautiful interactive animations and transitions
 * - Fully adaptive mobile, tablet and desktop experiences
 *
 * Transitions to the authenticated workspace after user onboarding.
 */
const LandingPage = () => {
  const [showWorkspace, setShowWorkspace] = useState(false);
  const ctaRef = useRef(null);

  // Transition to workspace after first CTA click or after delay
  useEffect(() => {
    const handleCtaClick = () => {
      setShowWorkspace(true);
    };

    const timeoutId = setTimeout(() => {
      // Auto-transition after 3 seconds if user hasn't interacted
      setShowWorkspace(true);
    }, 3000);

    // If CTA is clicked, clear timeout and transition
    if (ctaRef.current) {
      // The click handler on the CTA will setShowWorkspace
    }

    return () => {
      clearTimeout(timeoutId);
    };
  }, []);

  if (showWorkspace) {
    return null; // Render nothing, let App take over
  }

  return (
    <div id="landing-page">
      <div className="landing-container">
        <h1 className="landing-title">K.E.Y.</h1>
        <p className="landing-subtitle">
          AI Orchestration Platform
        </p>

        <button
          ref={ctaRef}
          className="landing-cta"
          onClick={() => setShowWorkspace(true)}
        >
          Start Orchestrating
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12h14M12 5l7 7-7 7" />
          </svg>
        </button>

        <div className="features">
          <div className="feature">
            <div className="feature-icon" />
            <h3>Intelligent Routing</h3>
            <p>
              Dynamic provider selection with balanced, cost, and quality strategies
              for optimal performance
            </p>
          </div>
          <div className="feature">
            <div className="feature-icon" />
            <h3>Real-time Collaboration</h3>
            <p>
              Live agent activity monitoring with topological visualizations and
              task dependency tracking
            </p>
          </div>
          <div className="feature">
            <div className="feature-icon" />
            <h3>Cost Intelligence</h3>
            <p>
              Estimated cost tracking with per-provider pricing and usage ledger
              integration
            </p>
          </div>
        </div>

        <div className="globe-container">
          <div className="globe">
            <div className="orbit-line" />
            <div className="globe-point" style={{ top: "20%", left: "30%" }} />
            <div className="globe-point" style={{ top: "70%", left: "70%" }} />
            <div className="globe-point" style={{ top: "80%", left: "20%" }} />
          </div>
        </div>

        <div className="navigation-hint">
          <a href="#">Learn how it works</a>
        </div>
      </div>
    </div>
  );
};

export default LandingPage;