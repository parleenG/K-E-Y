import React from 'react';
import './landing-page.css';

/** K.E.Y. public entry experience. Authentication transitions belong to the parent app. */
export default function LandingPage({ onGetStarted, onSignIn }) {
  return (
    <main id="landing-page" className="key-landing">
      <div className="key-landing__shell">
        <header className="key-landing__nav">
          <a className="key-landing__brand" href="#top" aria-label="K.E.Y. home"><span className="key-landing__mark">K</span><span>K.E.Y.</span></a>
          <div className="key-landing__nav-actions">
            <button type="button" className="key-landing__text-button" onClick={onSignIn}>Sign in</button>
            <button type="button" className="key-landing__nav-cta" onClick={onGetStarted}>Get started <span aria-hidden="true">↗</span></button>
          </div>
        </header>
        <section className="key-landing__hero" id="top">
          <div className="key-landing__copy">
            <div className="key-landing__eyebrow"><span /> MULTI-AGENT ORCHESTRATION WORKSPACE</div>
            <h1>Move from a prompt to a <em>coordinated build.</em></h1>
            <p className="key-landing__lead">K.E.Y. turns complex objectives into supervised work: plan the tasks, assign capable agents, share context, and bring the verified result together.</p>
            <div className="key-landing__actions">
              <button type="button" className="key-landing__primary" onClick={onGetStarted}>Start orchestrating <span aria-hidden="true">→</span></button>
              <button type="button" className="key-landing__secondary" onClick={onSignIn}>I already have an account</button>
            </div>
            <div className="key-landing__proof"><span>PLAN</span><i /><span>ASSIGN</span><i /><span>EXECUTE</span><i /><span>SYNTHESIZE</span></div>
          </div>
          <div className="key-landing__visual" aria-label="Illustration of a coordinated agent execution flow">
            <div className="key-landing__visual-top"><span>EXECUTION OVERVIEW</span><span className="key-landing__live"><i /> SUPERVISED FLOW</span></div>
            <div className="key-landing__objective"><span>OBJECTIVE / 001</span><strong>Turn a complex goal into coordinated work</strong><small>Illustrative workflow · not live telemetry</small></div>
            <div className="key-landing__flow">
              <div className="key-landing__node key-landing__node--lead"><span>01</span><strong>Plan</strong><small>Break down the objective</small></div>
              <div className="key-landing__branches">
                <div className="key-landing__node"><span>02A</span><strong>Research</strong><small>Gather context</small></div>
                <div className="key-landing__node"><span>02B</span><strong>Build</strong><small>Execute a task</small></div>
                <div className="key-landing__node"><span>02C</span><strong>Review</strong><small>Check the result</small></div>
              </div>
              <div className="key-landing__node key-landing__node--result"><span>03</span><strong>Synthesize</strong><small>Bring work into one deliverable</small></div>
            </div>
            <div className="key-landing__visual-foot"><span>SHARED CONTEXT</span><span>TOKEN-AWARE ROUTING</span><span>HUMAN SUPERVISION</span></div>
          </div>
        </section>
        <section className="key-landing__capabilities" aria-label="K.E.Y. capabilities">
          <article><span>01 / ORCHESTRATION</span><h2>One objective. A structured plan.</h2><p>Translate a request into manageable tasks with clear ownership and execution order.</p></article>
          <article><span>02 / SHARED CONTEXT</span><h2>Agents work from the same context.</h2><p>Keep relevant project knowledge available across handoffs without repeating everything.</p></article>
          <article><span>03 / TOKEN INTELLIGENCE</span><h2>Use context deliberately.</h2><p>Reduce unnecessary context transfer while keeping the information each task needs.</p></article>
        </section>
        <footer className="key-landing__footer"><span>K.E.Y. / HYBRID OPERATIONS</span><span>Plan carefully. Execute transparently.</span></footer>
      </div>
    </main>
  );
}
