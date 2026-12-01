import { type FC, useEffect, useId, useRef, useState } from "react";
import { InfiniteGridMenu, type MenuItem } from "./menu/helpers/grid";
import { defaultItems } from "./menu/data/default";
import "@fontsource/plus-jakarta-sans"; // Defaults to weight 400

interface InfiniteMenuProps {
	items?: MenuItem[];
}

const formatDate = (item: MenuItem) => item.date?.toLocaleDateString(item.locale, {
	year: "numeric",
	month: "long",
	day: "numeric",
	timeZone: "UTC",
});

const InfiniteMenu: FC<InfiniteMenuProps> = ({ items = defaultItems }) => {
	const menuItems = items.length ? items : defaultItems;
	const pathId = useId();
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const planetRef = useRef<HTMLDivElement>(null);
	const [activeItem, setActiveItem] = useState<MenuItem>(menuItems[0]);
	const [isMoving, setIsMoving] = useState(true);
	const [webglAvailable, setWebglAvailable] = useState(true);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;

		let lastIndex: number | null = null;
		let sketch: InfiniteGridMenu;
		try {
			sketch = new InfiniteGridMenu(
				canvas,
				menuItems,
				(index) => {
					if (lastIndex === index) return;
					lastIndex = index;
					setActiveItem(menuItems[index % menuItems.length]);
				},
				setIsMoving,
				(instance) => instance.run(),
				([x, y, z, w]) => {
					const planet = planetRef.current;
					if (!planet) return;
					const yaw = Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + x * x));
					const pitch = Math.asin(Math.max(-1, Math.min(1, 2 * (w * x - y * z))));
					const roll = Math.atan2(2 * (w * z + x * y), 1 - 2 * (x * x + z * z));
					planet.style.setProperty("--planet-x", `${yaw * 65}px`);
					planet.style.setProperty("--planet-y", `${pitch * 65}px`);
					planet.style.setProperty("--planet-roll", `${roll}rad`);
				},
			);
		} catch {
			setWebglAvailable(false);
			return;
		}

		const handleResize = () => sketch.resize();
		window.addEventListener("resize", handleResize);
		return () => {
			window.removeEventListener("resize", handleResize);
			sketch.dispose();
		};
	}, [menuItems]);

	return (
		<main className="travel-page">
			<div className="ambient" aria-hidden="true">
				<div key={activeItem.image} className="ambient-photo" style={{ backgroundImage: `url("${activeItem.image}")` }} />
			</div>

			<section className={`experience${webglAvailable ? "" : " experience--unavailable"}`} aria-label="Els nostres viatges">
				<div className={`sphere-wrap${webglAvailable ? "" : " sphere-wrap--unavailable"}`}>
					{webglAvailable && <div className="planet-scene" aria-hidden="true">
						<div className="planet-orbit planet-orbit--outer" />
						<div className="planet-orbit planet-orbit--inner" />
						<div className="planet" ref={planetRef}>
							<div className="planet-surface" />
							<div className="planet-shade" />
						</div>
					</div>}
					<canvas ref={canvasRef} className="sphere-canvas" aria-hidden="true" />
					{webglAvailable && (
						<>
							<svg className={`destination${isMoving ? " destination--moving" : ""}`} viewBox="0 0 1000 1000" aria-hidden="true">
								<defs>
									<path id={`${pathId}-title`} d="M 125,500 A 375,375 0 0 1 875,500" />
									<path id={`${pathId}-date`} d="M 110,500 A 390,390 0 0 0 890,500" />
								</defs>
								<text className="destination-title" textAnchor="middle"><textPath href={`#${pathId}-title`} startOffset="50%">{activeItem.title}</textPath></text>
								{activeItem.date && <text className="destination-date" textAnchor="middle"><textPath href={`#${pathId}-date`} startOffset="50%">{formatDate(activeItem)}</textPath></text>}
							</svg>
							<div className="sr-only"><h1>{activeItem.title}</h1>{activeItem.date && <p>{formatDate(activeItem)}</p>}</div>
						</>
					)}
					{!webglAvailable && <p className="fallback-message">El teu navegador no pot mostrar l'esfera. Descobreix els viatges a continuació.</p>}
				</div>
			</section>

			<div className={webglAvailable ? "sr-only" : "trip-list"}>
				<ul>
					{menuItems.map((item) => (
						<li key={`${item.title}-${item.image}`}>
							<img src={item.image} alt="" loading="lazy" decoding="async" />
							<div><h3>{item.title}</h3>{item.date && <p>{formatDate(item)}</p>}</div>
						</li>
					))}
				</ul>
			</div>
		</main>
	);
};

export default InfiniteMenu;
