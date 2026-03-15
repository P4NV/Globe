// import { motion } from "motion/react"
import EarthGlobe from "./assets/EarthGlobe.jsx";
import './App.css'

export default function App() {
    const handleContinentClick = (continent) => {
        // continent = { id, name, hl, step, data }
        // Replace with your router navigation, e.g.:
        // navigate(`/continent/${continent.id}`)
        console.log('Navigate to:', continent.name, continent)
    }

    return (
        <div style={{ minHeight: '100vh', background: '#06070f', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <EarthGlobe onContinentClick={handleContinentClick} />
        </div>
    )
}
