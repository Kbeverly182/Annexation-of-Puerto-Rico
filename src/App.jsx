import React from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import Landing from './pages/Landing';
import SurvivorPool from './pages/SurvivorPool';
import RevivalSurvivorPool from './pages/RevivalSurvivorPool';
import ConfidencePool from './pages/ConfidencePool';
import LineupPool from './pages/LineupPool';
import PlayerProps from './pages/PlayerProps';
import PoultryBowl from './pages/PoultryBowl';
import JonesLanding from './pages/JonesLanding';
import JonesLeague from './pages/JonesLeague';
import Boxes from './pages/Boxes';
import ChampBoxes from './pages/ChampBoxes';
import PowerRankings from './pages/PowerRankings';
import PrecisionPool from './pages/PrecisionPool';
import SiteLink from './components/SiteLink';

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<><Landing /><SiteLink /></>} />
        <Route path="/survivor" element={<SurvivorPool />} />
        <Route path="/revival" element={<RevivalSurvivorPool />} />
        <Route path="/confidence" element={<ConfidencePool />} />
        <Route path="/lineup" element={<LineupPool />} />
        <Route path="/props" element={<PlayerProps />} />
        <Route path="/poultry" element={<PoultryBowl />} />
        <Route path="/poultry-beta" element={<PoultryBowl beta />} />
        <Route path="/jones" element={<JonesLanding />} />
        <Route path="/jones/league" element={<JonesLeague />} />
        <Route path="/jones/beta" element={<JonesLeague beta />} />
        <Route path="/christmas" element={<Boxes />} />
        <Route path="/christmas/beta" element={<Boxes beta />} />
        {/* Boxes of Beef — Championship Week (hidden: not linked from the landing page) */}
        <Route path="/boxes-of-beef" element={<ChampBoxes />} />
        <Route path="/boxes-of-beef/beta" element={<ChampBoxes beta />} />
        <Route path="/power-rankings" element={<PowerRankings />} />
        <Route path="/precision-pool" element={<PrecisionPool />} />
      </Routes>
    </HashRouter>
  );
}
