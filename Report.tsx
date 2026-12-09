import { useState, useRef, useEffect } from "react";
import type { User } from "firebase/auth";
import { addLocalItem, api, auth } from "./client";
import { MapPin, Sparkles } from "lucide-react";
const key = import.meta.env.VITE_MAPS_API_KEY;
let maps: Promise<void>;
function loadMaps() {
  return (maps ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src =
      "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(key);
    s.onload = () => resolve();
    s.onerror = () => reject(Error("Unable to load Maps"));
    document.head.append(s);
  }));
}
export default function Report({
  type,
  user,
  go,
}: {
  type: string;
  user: User | null;
  go: (p: string) => void;
}) {
  const id = "draft-" + type;
  const [d, D] = useState<Record<string, string>>(() =>
    JSON.parse(sessionStorage.getItem(id) || "{}"),
  );
  const [msg, M] = useState(""),
    [busy, B] = useState(false);
  const map = useRef<HTMLDivElement>(null),
    [point, S] = useState<{ lat: number; lng: number } | null>(null);
  const put = (v: Record<string, string>) => D((old) => ({ ...old, ...v }));
  useEffect(() => {
    if (!key) return;
    let live = true;
    loadMaps()
      .then(() => {
        if (!live || !map.current) return;
        const m = new google.maps.Map(map.current, {
          center: { lat: 20, lng: 78 },
          zoom: 4,
        });
        const pin = new google.maps.Marker({ map: m });
        m.addListener("click", async (e: google.maps.MapMouseEvent) => {
          if (!e.latLng) return;
          pin.setPosition(e.latLng);
          const p = e.latLng.toJSON();
          S(p);
          try {
            const r = await new google.maps.Geocoder().geocode({ location: p });
            put({ location: r.results[0].formatted_address });
          } catch {
            put({ location: p.lat + ", " + p.lng });
          }
        });
      })
      .catch(() => M("Map unavailable. Enter the location manually."));
    return () => {
      live = false;
    };
  }, []);
  function save() {
    try {
      sessionStorage.setItem(id, JSON.stringify(d));
      M("Draft saved in this tab until you close it.");
    } catch {
      M("Draft too large for this browser. Try a smaller photo.");
    }
  }
  async function run(analyze = false) {
    B(true);
    M("");
    try {
      if (!auth || !user) {
        if (analyze) {
          M(
            "Photo attached locally. Fill in the item details below and submit your report.",
          );
          return;
        }
        addLocalItem({
          type,
          name: d.name || "",
          category: d.category || "",
          brand: d.brand || "",
          model: d.model || "",
          color: d.color || "",
          date: d.date ? new Date(d.date).toISOString() : new Date().toISOString(),
          description: d.description || "",
          location: d.location || "",
        });
        sessionStorage.removeItem(id);
        go("dashboard");
        return;
      }
      if (analyze) {
        const r = await api({ action: "analyze", image: d.image });
        put(
          Object.fromEntries(
            ["brand", "model", "category", "description", "color"].map((k) => [
              k,
              r[k] || d[k] || "",
            ]),
          ),
        );
        M("Review the suggested details before submitting.");
        return;
      }
      let coords = point;
      if (key && !coords) {
        await loadMaps();
        const r = await new google.maps.Geocoder().geocode({
          address: d.location,
        });
        coords = r.results[0].geometry.location.toJSON();
      }
      await api({
        brand: "",
        model: "",
        color: "",
        ...d,
        ...coords,
        date: new Date(d.date).toISOString(),
        action: "report",
        type,
      });
      sessionStorage.removeItem(id);
      go("dashboard");
    } catch (e) {
      save();
      M((e as Error).message);
    } finally {
      B(false);
    }
  }
  const field = (k: string, label: string, required = false, area = false) => {
    const props = {
      value: d[k] || "",
      required,
      maxLength: area ? 1200 : 100,
      onChange: (e: any) => {
        if (k === "location") S(null);
        put({ [k]: e.target.value });
      },
    };
    return (
      <label className={area || k === "location" ? "wide" : ""}>
        {label}
        {required ? " *" : ""}
        {area ? (
          <textarea {...props} />
        ) : (
          <input {...props} type={k === "date" ? "datetime-local" : "text"} />
        )}
      </label>
    );
  };
  return (
    <section className="wrap page report">
      <h1>Report a {type} item</h1>
      <p>
        Describe the item without revealing private identifiers. Fields marked *
        are required.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <label className="wide">
          Item photo · JPG, PNG or WebP up to 2 MB
          <input
            type="file"
            accept="image/jpeg,image/webp,image/png"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              put({ image: "" });
              if (!f) return;
              try {
                if (
                  f.size > 2000000 ||
                  !["image/jpeg", "image/png", "image/webp"].includes(f.type)
                )
                  throw Error();
                (await createImageBitmap(f)).close();
                const r = new FileReader();
                r.onload = () => put({ image: String(r.result) });
                r.readAsDataURL(f);
                M("");
              } catch {
                e.target.value = "";
                M("Choose a valid JPG, PNG or WebP under 2 MB.");
              }
            }}
          />
        </label>
        {d.image && (
          <div className="actions wide">
            <img src={d.image} alt="Selected item" />
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => run(true)}
            >
              <Sparkles />
              Analyze photo
            </button>
          </div>
        )}
        {field("name", "Item name", true)}
        {field("category", "Category", true)}
        {field("brand", "Brand")}
        {field("model", "Model")}
        {field("color", "Color")}
        {field("date", "Date and time " + type, true)}
        {field("description", "Item description", true, true)}
        {field("location", "Public place or neighborhood", true)}
        {key ? (
          <div
            ref={map}
            className="map wide"
            aria-label="Click to select location"
          />
        ) : (
          <a
            className="wide"
            href={
              "https://www.google.com/maps/search/?api=1&query=" +
              encodeURIComponent(d.location || "near me")
            }
            target="_blank"
            rel="noreferrer"
          >
            <MapPin />
            Check location in Google Maps
          </a>
        )}
        {field(
          "evidence",
          "Private identifying details for verification",
          true,
          true,
        )}
        <small className="wide">
          Only include item details such as hidden marks or contents. Never
          enter passwords or payment details.
        </small>
        <div className="wide actions">
          <button className="btn primary" disabled={busy}>
            {busy ? "Processing…" : "Submit report"}
          </button>
          <button type="button" className="btn" onClick={save}>
            Save draft
          </button>
          <button
            type="button"
            onClick={() => {
              sessionStorage.removeItem(id);
              D({});
              S(null);
              M("Draft removed.");
              const f =
                document.querySelector<HTMLInputElement>("input[type=file]");
              if (f) f.value = "";
            }}
          >
            Clear draft
          </button>
        </div>
        <p className="wide" role="status">
          {msg}
        </p>
      </form>
    </section>
  );
}
