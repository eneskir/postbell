//! Guides an AI app reads through `postbell --mcp` (`list_guides`, `get_guide`): how to make a post's pages, or to
//! build something around Postbell for the designer. Text only; Postbell never runs, downloads or schedules what a guide describes.

pub struct Guide {
    pub id: &'static str,
    /// When to read it.
    pub summary: &'static str,
    /// Markdown; its first line is the title.
    pub text: &'static str,
}

pub const GUIDES: [Guide; 4] = [
    Guide {
        id: "brand-rules",
        summary: "Before the first post for a brand, when the designer corrects the same thing again, or when they want a brand's pictures or writing to be a certain way: how to read, propose and follow a brand's rules.",
        text: include_str!("../guides/brand-rules.md"),
    },
    Guide {
        id: "carousel-pages",
        summary: "A post needs pages of text and photos, such as a carousel, and the designer has no finished images: how to plan, write and correct the pages Postbell draws.",
        text: include_str!("../guides/carousel-pages.md"),
    },
    Guide {
        id: "news-collector",
        summary: "The designer wants posts about news in a field: collect headlines from feeds with a small script, then draft posts with their sources.",
        text: include_str!("../guides/news-collector.md"),
    },
    Guide {
        id: "phone-alerts",
        summary: "The designer wants a message on their phone when posts wait for a decision.",
        text: include_str!("../guides/phone-alerts.md"),
    },
];

impl Guide {
    pub fn title(&self) -> &'static str {
        self.text.lines().next().unwrap_or_default().trim_start_matches("# ")
    }
}
