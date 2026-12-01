import { type CSSProperties, type FC, useEffect, useId, useRef, useState } from "react";
import { InfiniteGridMenu, type MenuItem } from "./menu/helpers/grid";
import { defaultItems } from "./menu/data/default";
import "@fontsource/plus-jakarta-sans"; // Defaults to weight 400

interface InfiniteMenuProps {
	items?: MenuItem[];
}

const dateLocale = (item: MenuItem) => Intl.DateTimeFormat.supportedLocalesOf(item.locale ?? "es-ES")[0] ?? "es-ES";

const formatDate = (item: MenuItem) => item.date?.toLocaleDateString(dateLocale(item), {
	year: "numeric",
	month: "long",
	day: "numeric",
	timeZone: "UTC",
});

const AnimatedTextPath: FC<{ href: string; text: string }> = ({ href, text }) => {
	const characters = Array.from(text.normalize("NFC"));
	const middle = (characters.length - 1) / 2;
	return (
		<textPath href={href} startOffset="50%" xmlSpace="preserve">
			{characters.map((character, index) => (
				<tspan key={index} className="destination-letter" style={{
					"--letter-step": Math.min(Math.abs(index - middle), 12),
				} as CSSProperties}>{character}</tspan>
			))}
		</textPath>
	);
};

const InfiniteMenu: FC<InfiniteMenuProps> = ({ items = defaultItems }) => {
	const menuItems = items.length ? items : defaultItems;
	const pathId = useId();
	const canvasRef = useRef<HTMLCanvasElement>(null);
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
				<div className="distant-moon" />
				<div className="shooting-star shooting-star--first" />
				<div className="shooting-star shooting-star--second" />
			</div>

			<section className={`experience${webglAvailable ? "" : " experience--unavailable"}`} aria-label="Nuestros viajes">
				<div className={`sphere-wrap${webglAvailable ? "" : " sphere-wrap--unavailable"}`}>
					<canvas ref={canvasRef} className="sphere-canvas" aria-hidden="true" />
					{webglAvailable && (
						<>
							<svg className={`destination${isMoving ? " destination--moving" : ""}`} viewBox="0 0 1000 1000" aria-hidden="true">
								<defs>
									<path id={`${pathId}-title`} d="M 150,500 A 350,350 0 0 1 850,500" />
									<path id={`${pathId}-date`} d="M 120,500 A 380,380 0 0 0 880,500" />
								</defs>
								<text className="destination-title" textAnchor="middle"><AnimatedTextPath href={`#${pathId}-title`} text={activeItem.title} /></text>
								{activeItem.date && <text className="destination-date" lang={dateLocale(activeItem)} textAnchor="middle"><AnimatedTextPath href={`#${pathId}-date`} text={formatDate(activeItem) ?? ""} /></text>}
							</svg>
							<div className="sr-only"><h1>{activeItem.title}</h1>{activeItem.date && <p lang={dateLocale(activeItem)}>{formatDate(activeItem)}</p>}</div>
						</>
					)}
					{!webglAvailable && <p className="fallback-message">Tu navegador no puede mostrar la esfera. Descubre los viajes a continuación.</p>}
				</div>
			</section>

			<div className={webglAvailable ? "sr-only" : "trip-list"}>
				<ul>
					{menuItems.map((item) => (
						<li key={`${item.title}-${item.image}`}>
							<img src={item.image} alt="" loading="lazy" decoding="async" />
							<div><h3>{item.title}</h3>{item.date && <p lang={dateLocale(item)}>{formatDate(item)}</p>}</div>
						</li>
					))}
				</ul>
			</div>
		</main>
	);
};

export default InfiniteMenu;
