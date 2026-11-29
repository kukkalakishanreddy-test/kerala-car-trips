
import BookingForm from "@/components/BookingForm";
import KeralaCircuitCard from "@/components/KeralaCircuitCard";
import FloatingWhatsApp from "@/components/FloatingWhatsApp";
import CustomerChat from "@/components/CustomerChat";

import {
  ArrowRight,
  Check,
  MapPin,
  Menu,
  MessageCircle,
  ShieldCheck,
  CarFront,
  Route,
  Palmtree,
  Star,
  Quote,
  Users,
  Snowflake,
  Armchair,
  Luggage,
} from "lucide-react";

const tours = [
  {
    name: "Kochi City & Local Travel",
    image: "/images/kochi-local-tour.png",
    tag: "Kochi special rate",
    description:
      "Explore Fort Kochi → Mattancherry → Marine Drive → local city attractions.",
    details: "130 km trip limit • Additional km: ₹17/km",
    price: "₹2,000",
  },
];

const benefits = [
  {
    icon: CarFront,
    title: "Private, comfortable rides",
    body: "A dedicated car and driver for your family, group or business trip.",
  },
  {
    icon: Route,
    title: "Flexible itineraries",
    body: "Choose popular routes or ask us to tailor a trip to your schedule.",
  },
  {
    icon: ShieldCheck,
    title: "Clear trip details",
    body: "Confirm the kilometres, duration, inclusions and final price before travel.",
  },
  {
    icon: MessageCircle,
    title: "Easy communication",
    body: "Discuss your pickup, luggage and itinerary directly with our team.",
  },
];

const vehicles = [
  {
    name: "Maruti Suzuki Dzire",
    category: "Economy Sedan",
    passengers: "4 Passengers",
    image: "/images/dzire.jpg",
    description:
      "A comfortable and economical choice for couples, small families and city sightseeing.",
    bestFor: "Couples & Small Families",
    facilities: [
      "Air conditioning",
      "Comfortable seating",
      "Private vehicle",
      "Dedicated driver",
      "Boot luggage space",
    ],
  },
  {
    name: "Toyota Innova",
    category: "Family & Group Travel",
    passengers: "7 Passengers",
    image: "/images/innova.jpg",
    description:
      "A spacious family-friendly vehicle for sightseeing, hill station trips and longer Kerala journeys.",
    bestFor: "Families & Groups",
    facilities: [
      "Air conditioning",
      "Spacious seating",
      "Private vehicle",
      "Dedicated driver",
      "Luggage space",
    ],
  },
];

const sampleStories = [
  {
    name: "Rahul Sharma",
    destination: "Kochi",
    title: "A wonderful experience exploring Kochi",
    review:
      "We had a lovely time exploring Kochi. We visited the charming streets of Fort Kochi, admired the famous Chinese fishing nets, explored the historic buildings of Mattancherry and enjoyed the beautiful waterfront views at Marine Drive. The city had a wonderful combination of history, culture and coastal beauty. We enjoyed every moment of our sightseeing experience and took home some beautiful memories.",
    initials: "RS",
    trip: "Kochi Local Sightseeing",
    rating: 5,
  },
  {
    name: "Priya Mehta",
    destination: "Munnar",
    title: "Beautiful tea plantations and breathtaking views",
    review:
      "Our trip to Munnar was truly memorable. We enjoyed driving through the winding mountain roads surrounded by endless green tea plantations. The cool mountain breeze, mist-covered hills and breathtaking viewpoints made the journey special. We stopped at beautiful scenic locations, captured wonderful photographs and enjoyed the peaceful atmosphere of the hills. Munnar was everything we had hoped for and more!",
    initials: "PM",
    trip: "Munnar Hill Station Tour",
    rating: 5,
  },
  {
    name: "Arjun Nair",
    destination: "Alleppey",
    title: "A peaceful escape into Kerala's backwaters",
    review:
      "We had an amazing experience visiting Alleppey. The beautiful backwaters, traditional houseboats, coconut trees and peaceful village scenery made the trip unforgettable. We enjoyed watching the calm waterways, seeing local village life and taking in the natural beauty all around us. It was a refreshing break from our busy routine and one of the most relaxing experiences of our Kerala holiday.",
    initials: "AN",
    trip: "Alleppey Backwater Experience",
    rating: 5,
  },
];

export default function Home() {
  const businessName =
    process.env.NEXT_PUBLIC_BUSINESS_NAME ||
    "Kerala car rentals, vacation and holidays";

  return (
    <main>
      <header className="site-header">
        <div className="container nav">
          <a href="#home" className="brand" aria-label={`${businessName} home`}>
            <span className="brand-mark">
              <Palmtree size={30} />
            </span>

            <span>
              {businessName}
              <small>TOURS • TAXI • TRANSFERS</small>
            </span>
          </a>

          <nav className="desktop-nav">
            <a href="#home">Home</a>
            <a href="#packages">Tour Packages</a>
            <a href="#services">Taxi Services</a>
            <a href="#vehicles">Our Vehicles</a>
            <a href="#about">About Us</a>
            <a href="#reviews">Reviews</a>
            <a href="#contact">Contact</a>
          </nav>

          {/* Live customer support chat button */}
          <CustomerChat>
            <MessageCircle size={17} />
            Live Chat Support
          </CustomerChat>

          <a
            className="mobile-menu"
            href="#booking"
            aria-label="Send trip enquiry"
          >
            <Menu size={24} />
          </a>
        </div>
      </header>

      <section className="hero hero-reference" id="home">
        <div className="hero-bg" />

        <div className="container hero-grid">
          <div className="hero-copy">
            <span className="hero-kicker">DISCOVER KERALA</span>

            <h1>
              Plan Your
              <br />
              <em>Journey</em>
            </h1>

            <p>
              Explore the breathtaking beauty of Kerala with our customized
              tour packages and reliable taxi services.
            </p>

            <div className="hero-highlights">
              <div>
                <CarFront size={23} />
                <span>
                  Custom Tour
                  <br />
                  Packages
                </span>
              </div>

              <div>
                <ShieldCheck size={23} />
                <span>
                  Comfortable
                  <br />
                  Vehicles
                </span>
              </div>

              <div>
                <Check size={23} />
                <span>
                  Safe & Reliable
                  <br />
                  Travel
                </span>
              </div>

              <div>
                <MessageCircle size={23} />
                <span>
                  24/7
                  <br />
                  Support
                </span>
              </div>
            </div>
          </div>

          <div className="hero-enquiry" id="booking">
            <BookingForm />
          </div>
        </div>
      </section>

      <section className="section" id="packages">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Made for your kind of travel</span>
              <h2>
                Popular ways to
                <br />
                explore Kerala.
              </h2>
            </div>
          </div>

          <div className="tour-grid">
            {tours.map((tour) => (
              <article
                className="tour-card card kochi-tour-card"
                key={tour.name}
              >
                <div className="kochi-card-heading">
                  <h3>Kochi Special Rate</h3>

                  <p>
                    Fort Kochi • Mattancherry • Marine Drive • Local City
                    Attractions
                  </p>
                </div>

                <div className="tour-image" style={{ position: "relative" }}>
                  <img
                    src={tour.image}
                    alt={tour.name}
                    className="image-cover"
                  />

                  <span
                    style={{
                      position: "absolute",
                      right: "16px",
                      bottom: "16px",
                      zIndex: 2,
                      background: "rgba(0, 0, 0, 0.82)",
                      color: "#fff",
                      padding: "9px 14px",
                      borderRadius: "8px",
                      fontSize: "20px",
                      fontWeight: 800,
                      lineHeight: 1.2,
                    }}
                  >
                    ₹2,000
                  </span>
                </div>

                <div className="tour-content">
                  <div className="tour-meta">
                    <span>
                      <MapPin size={14} />
                      Kerala
                    </span>
                  </div>

                  <p className="tour-route-details">{tour.details}</p>

                  <div className="tour-bottom">
                    <strong className="tour-price">{tour.price}</strong>

                    <a
                      href="#booking"
                      aria-label={`Enquire about ${tour.name}`}
                      className="round-arrow"
                    >
                      <ArrowRight size={18} />
                    </a>
                  </div>
                </div>
              </article>
            ))}

            <KeralaCircuitCard />
          </div>
        </div>
      </section>

      <section className="services-section section" id="services">
        <div className="container services-layout">
          <div className="services-intro">
            <span className="eyebrow">Travel, made simpler</span>

            <h2>
              More than a ride.
              <br />
              <em>A better journey.</em>
            </h2>

            <p>
              Whether you need a one-way transfer or a multi-day holiday, start
              with your destination and we will help you plan the details.
            </p>

            <a className="btn btn-primary" href="#booking">
              Tell us your plan <ArrowRight size={17} />
            </a>

            <div className="services-image">
              <img
                src="https://images.unsplash.com/photo-1500530850847-b586d89ba3ee?auto=format&fit=crop&w=1000&q=85"
                alt="Green mountain landscape in Kerala"
                className="image-cover"
              />
            </div>
          </div>

          <div className="benefit-grid">
            {benefits.map(({ icon: Icon, title, body }, i) => (
              <article className="benefit" key={title}>
                <span className="benefit-icon">
                  <Icon size={22} />
                </span>

                <span className="benefit-index">0{i + 1}</span>

                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* VEHICLE INFORMATION AND FACILITIES */}
      <section className="section vehicles-section" id="vehicles">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Comfort for every journey</span>

              <h2>
                Choose the right
                <br />
                vehicle for your trip.
              </h2>

              <p>
                Travel around Kerala in a comfortable private vehicle.
                Choose the right option for your family or group.
              </p>
            </div>
          </div>

          <div
            className="vehicles-grid"
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
              gap: "28px",
            }}
          >
            {vehicles.map((vehicle) => (
              <article
                key={vehicle.name}
                className="vehicle-card"
                style={{
                  background: "#fff",
                  borderRadius: "18px",
                  overflow: "hidden",
                  border: "1px solid #e8e8e8",
                  boxShadow: "0 8px 28px rgba(0,0,0,0.06)",
                }}
              >
                <div
                  style={{
                    position: "relative",
                    height: "240px",
                    background: "#f1f3f0",
                  }}
                >
                  <img
                    src={vehicle.image}
                    alt={`${vehicle.name} private taxi`}
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                    }}
                  />

                  <span
                    style={{
                      position: "absolute",
                      left: "16px",
                      bottom: "16px",
                      background: "#fff",
                      color: "#263d30",
                      padding: "8px 13px",
                      borderRadius: "30px",
                      fontSize: "12px",
                      fontWeight: 700,
                    }}
                  >
                    {vehicle.category}
                  </span>
                </div>

                <div style={{ padding: "24px" }}>
                  <h3
                    style={{
                      fontSize: "23px",
                      fontWeight: 750,
                      marginBottom: "8px",
                    }}
                  >
                    {vehicle.name}
                  </h3>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "9px",
                      marginBottom: "12px",
                    }}
                  >
                    <Users size={21} color="#527d53" />

                    <strong style={{ fontSize: "19px", color: "#527d53" }}>
                      {vehicle.passengers}
                    </strong>
                  </div>

                  <p
                    style={{
                      color: "#666",
                      lineHeight: 1.7,
                      fontSize: "14px",
                      marginBottom: "18px",
                    }}
                  >
                    {vehicle.description}
                  </p>

                  <div
                    style={{
                      background: "#f5f7f4",
                      padding: "13px",
                      borderRadius: "10px",
                      marginBottom: "18px",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "12px",
                        color: "#777",
                        display: "block",
                        marginBottom: "5px",
                      }}
                    >
                      IDEAL FOR
                    </span>

                    <strong style={{ fontSize: "14px", color: "#354d3a" }}>
                      {vehicle.bestFor}
                    </strong>
                  </div>

                  <div
                    style={{
                      fontSize: "14px",
                      fontWeight: 700,
                      marginBottom: "14px",
                    }}
                  >
                    Vehicle facilities
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "13px 8px",
                    }}
                  >
                    {vehicle.facilities.map((facility) => {
                      const FacilityIcon =
                        facility === "Air conditioning"
                          ? Snowflake
                          : facility === "Comfortable seating" ||
                              facility === "Spacious seating"
                            ? Armchair
                            : facility === "Boot luggage space" ||
                                facility === "Luggage space"
                              ? Luggage
                              : facility === "Dedicated driver"
                                ? Users
                                : ShieldCheck;

                      return (
                        <div
                          key={facility}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "7px",
                            fontSize: "12px",
                            color: "#555",
                          }}
                        >
                          <FacilityIcon
                            size={16}
                            color="#628b61"
                            style={{ flexShrink: 0 }}
                          />

                          <span>{facility}</span>
                        </div>
                      );
                    })}
                  </div>

                  <a
                    href="#booking"
                    className="btn btn-primary"
                    style={{
                      display: "flex",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: "9px",
                      width: "100%",
                      marginTop: "24px",
                    }}
                  >
                    Enquire about this vehicle
                    <ArrowRight size={17} />
                  </a>
                </div>
              </article>
            ))}
          </div>

          <p
            style={{
              textAlign: "center",
              marginTop: "25px",
              fontSize: "13px",
              color: "#777",
            }}
          >
            Passenger capacities exclude the driver. Luggage capacity and
            vehicle availability can be confirmed when booking.
          </p>
        </div>
      </section>

      {/* CUSTOMER TRAVEL STORIES */}
      <section className="section reviews-section" id="reviews">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Memorable Kerala Experiences</span>
              <h2>
                Stories from
                <br />
                beautiful Kerala.
              </h2>

              <p>
                Discover the natural beauty, scenic landscapes and unforgettable
                experiences Kerala has to offer.
              </p>
            </div>
          </div>

          <div className="reviews-grid">
            {sampleStories.map((story) => (
              <article className="review-card" key={story.destination}>
                <div className="review-card-top">
                  <span className="review-avatar">{story.initials}</span>

                  <span className="review-destination">
                    <MapPin size={14} />
                    {story.destination}, Kerala
                  </span>
                </div>

                <div
                  className="review-stars"
                  aria-label={`${story.rating} out of 5 stars`}
                >
                  {Array.from({ length: story.rating }, (_, i) => (
                    <Star key={i} size={17} fill="currentColor" />
                  ))}
                </div>

                <span className="review-quote-icon">
                  <Quote size={25} />
                </span>

                <h3>{story.title}</h3>

                <p className="review-text">"{story.review}"</p>

                <div className="review-card-bottom">
                  <strong>{story.name}</strong>
                  <span>{story.trip}</span>
                </div>
              </article>
            ))}
          </div>

          <div className="reviews-bottom">
            <p>
              Ready to create your own unforgettable Kerala travel experience?
            </p>

            <a href="#booking" className="btn btn-primary">
              Plan your journey <ArrowRight size={17} />
            </a>
          </div>
        </div>
      </section>

      <section className="closing-strip" id="about">
        <div className="container closing-inner">
          <div>
            <span className="eyebrow">Your Kerala story starts here</span>
            <h2>Ready to take the scenic route?</h2>
          </div>

          <a className="btn btn-lime" href="#booking">
            Plan a trip <ArrowRight size={17} />
          </a>
        </div>
      </section>

      <footer className="footer" id="contact">
        <div className="container footer-main">
          <a href="#" className="brand footer-brand">
            <span className="brand-mark">
              <Route size={23} />
            </span>

            <span>
              {businessName}
              <small>TOURS • TAXI • TRANSFERS</small>
            </span>
          </a>

          <p>Private taxi journeys and custom Kerala tour enquiries.</p>

          <div className="footer-links">
            <a href="#packages">Packages</a>
            <a href="#services">Services</a>
            <a href="#vehicles">Vehicles</a>
            <a href="#reviews">Reviews</a>
            <a href="#booking">Contact / Enquire</a>
          </div>
        </div>

        <div className="container footer-bottom">
          <span>
            © {new Date().getFullYear()} {businessName}. All rights reserved.
          </span>

          <span>Travel responsibly. Leave only footprints.</span>
        </div>
      </footer>

      <FloatingWhatsApp />
    </main>
  );
}
