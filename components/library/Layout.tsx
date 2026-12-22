import { NextComponentType } from "next";
import { useRouter } from "next/router";
import { ReactNode } from "react";
import { BootIntro, ConsoleGreeting, NavBar, NavTerminal, TargetCursor } from "..";
import OrbitTransition from "components/orbit/OrbitTransition";
import { ORBIT_PATH } from "lib/orbit/launch";

const Layout: NextComponentType<any, any, { children: ReactNode }> = ({ children }) => {
  // The globe has the whole screen, and its own link home.
  const fullScreen = useRouter().pathname === ORBIT_PATH;
  return (
    <>
      <ConsoleGreeting />
      <TargetCursor />
      {!fullScreen && <NavBar />}
      <NavTerminal />
      <BootIntro />
      <OrbitTransition />
      {/* Bottom padding keeps the footer clear of the nav terminal where it
          overlaps the content column; NavTerminal publishes the value. */}
      <main
        id="main-content"
        tabIndex={-1}
        className="pt-16 pb-[var(--terminal-inset,0px)] outline-none transition-[padding-bottom] duration-[420ms] motion-reduce:transition-none"
      >
        {children}
      </main>
    </>
  );
};

export default Layout;
