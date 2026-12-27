//! Présentation commune des feuilles : un titre, un bilan en une phrase, puis un
//! tableau avec ses filtres et ses en-têtes figés.

use std::borrow::Cow;

use rust_xlsxwriter::{
    ConditionalFormatDataBar, ConditionalFormatType, DocProperties, ExcelDateTime, Format,
    FormatAlign, FormatBorder, FormatUnderline, IgnoreError, Workbook, Worksheet, XlsxError,
};
use time::Date;
use time::format_description::StaticFormatDescription;
use time::macros::format_description;

use super::links;

// Couleurs de Hublot, thème clair (`frontend/src/design/tokens.css`).
const INK: u32 = 0x10293A;
const INK_MUTED: u32 = 0x4A6272;
const SEA: u32 = 0x1B5E7B;
const SKY_DEEP: u32 = 0xD3E3E8;
const LINE: u32 = 0xC9DAE0;

/// Lignes de chaque feuille, comptées depuis zéro. Le tableau suit l'en-tête.
const TITLE_ROW: u32 = 0;
const SUMMARY_ROW: u32 = 1;
const HEADER_ROW: u32 = 2;

/// Longueur maximale d'un texte dans une case d'Excel.
const TEXT_MAX: usize = 32_767;
/// Papier A4, dans la numérotation d'Excel.
const A4: u8 = 9;

/// Colonne d'un tableau.
pub struct Column {
    title: &'static str,
    /// En caractères. Le bouton du filtre en prend trois, à droite du titre.
    width: f64,
    /// Vrai pour poser chaque nombre sur une barre à sa mesure.
    bars: bool,
}

pub const fn column(title: &'static str, width: f64) -> Column {
    Column {
        title,
        width,
        bars: false,
    }
}

/// Colonne de nombres qui se lit comme un graphique.
pub const fn bars(title: &'static str, width: f64) -> Column {
    Column {
        title,
        width,
        bars: true,
    }
}

/// Contenu d'une case.
pub enum Cell<'a> {
    Empty,
    Text(Cow<'a, str>),
    Number(f64),
    Date(Date),
    /// Adresse web, montrée par le nom du site.
    Link(&'a str),
    /// Mot court sur un fond de couleur.
    Label(&'static str, Tone),
}

/// Fond d'une étiquette.
#[derive(Clone, Copy)]
pub enum Tone {
    Plain,
    Sky,
    Cire,
    Starboard,
    Port,
}

impl Tone {
    const ALL: [Tone; 5] = [
        Tone::Plain,
        Tone::Sky,
        Tone::Cire,
        Tone::Starboard,
        Tone::Port,
    ];

    fn color(self) -> Option<u32> {
        match self {
            Tone::Plain => None,
            Tone::Sky => Some(0xE4EEF1),
            Tone::Cire => Some(0xFFF2C7),
            Tone::Starboard => Some(0xE2F2EA),
            Tone::Port => Some(0xFBE9E6),
        }
    }
}

impl<'a> From<&'a str> for Cell<'a> {
    fn from(text: &'a str) -> Self {
        Cell::Text(text.into())
    }
}

impl From<String> for Cell<'_> {
    fn from(text: String) -> Self {
        Cell::Text(text.into())
    }
}

impl From<i32> for Cell<'_> {
    fn from(number: i32) -> Self {
        Cell::Number(number.into())
    }
}

impl From<usize> for Cell<'_> {
    fn from(number: usize) -> Self {
        Cell::Number(number as f64)
    }
}

impl From<Date> for Cell<'_> {
    fn from(date: Date) -> Self {
        Cell::Date(date)
    }
}

/// Une valeur absente laisse la case vide.
impl<'a, T: Into<Cell<'a>>> From<Option<T>> for Cell<'a> {
    fn from(value: Option<T>) -> Self {
        value.map_or(Cell::Empty, Into::into)
    }
}

/// Mises en forme, créées une fois pour tout le fichier.
struct Styles {
    title: Format,
    summary: Format,
    header: Format,
    text: Format,
    /// Texte qui resterait un texte même si la personne le retapait.
    quoted: Format,
    number: Format,
    date: Format,
    link: Format,
    /// Adresse sans lien, sur une seule ligne même si elle est très longue.
    address: Format,
    labels: [Format; Tone::ALL.len()],
}

impl Styles {
    fn new() -> Self {
        // Tout s'aligne à gauche, avec un peu d'air entre les colonnes.
        let base = Format::new()
            .set_align(FormatAlign::Left)
            .set_indent(1)
            .set_font_color(INK);
        let cell = base
            .clone()
            .set_align(FormatAlign::Top)
            .set_border_bottom(FormatBorder::Thin)
            .set_border_bottom_color(LINE);
        let text = cell.clone().set_text_wrap();
        Self {
            title: base.clone().set_bold().set_font_size(16),
            summary: base
                .clone()
                .set_font_color(INK_MUTED)
                .set_align(FormatAlign::Top),
            header: base
                .set_bold()
                .set_font_color(0xFFFFFF)
                .set_background_color(SEA)
                .set_align(FormatAlign::VerticalCenter)
                .set_text_wrap(),
            quoted: text.clone().set_quote_prefix(),
            text,
            number: cell.clone().set_num_format("0"),
            date: cell.clone().set_num_format("dd/mm/yyyy"),
            link: cell
                .clone()
                .set_font_color(SEA)
                .set_underline(FormatUnderline::Single),
            labels: Tone::ALL.map(|tone| match tone.color() {
                Some(color) => cell.clone().set_background_color(color),
                None => cell.clone(),
            }),
            address: cell,
        }
    }

    fn write(
        &self,
        sheet: &mut Worksheet,
        row: u32,
        column: u16,
        cell: &Cell<'_>,
    ) -> Result<(), XlsxError> {
        match cell {
            Cell::Empty => sheet.write_blank(row, column, &self.text)?,
            Cell::Text(text) => {
                let text = clean(text);
                let format = if looks_like_formula(&text) {
                    &self.quoted
                } else {
                    &self.text
                };
                sheet.write_string_with_format(row, column, text, format)?
            }
            Cell::Number(number) => {
                sheet.write_number_with_format(row, column, *number, &self.number)?
            }
            Cell::Date(date) => match excel_date(*date) {
                Some(date) => sheet.write_datetime_with_format(row, column, date, &self.date)?,
                None => {
                    sheet.write_string_with_format(row, column, french_date(*date), &self.date)?
                }
            },
            Cell::Link(address) => match links::link(address) {
                Some(link) => sheet.write_url_with_format(row, column, link, &self.link)?,
                None => {
                    sheet.write_string_with_format(row, column, clean(address), &self.address)?
                }
            },
            Cell::Label(text, tone) => {
                sheet.write_string_with_format(row, column, *text, &self.labels[*tone as usize])?
            }
        };
        Ok(())
    }
}

/// Fichier Excel en cours d'écriture.
pub struct Book {
    workbook: Workbook,
    styles: Styles,
    /// Début de chaque bilan : à qui est ce fichier, et de quand il date.
    origin: String,
}

impl Book {
    pub fn new(owner: &str, date: Date) -> Self {
        let mut workbook = Workbook::new();
        workbook.set_properties(
            &DocProperties::new()
                .set_title("Compétences et candidatures")
                .set_author(owner),
        );
        Self {
            workbook,
            styles: Styles::new(),
            origin: format!("Préparé par {owner} le {}.", french_date(date)),
        }
    }

    /// Ajoute une feuille. Sans aucune ligne, elle n'a que son titre et son
    /// bilan.
    pub fn add_sheet<'a, const COLUMNS: usize>(
        &mut self,
        name: &str,
        summary: &str,
        columns: &[Column; COLUMNS],
        rows: impl Iterator<Item = [Cell<'a>; COLUMNS]>,
    ) -> Result<(), XlsxError> {
        let styles = &self.styles;
        let sheet = self.workbook.add_worksheet().set_name(name)?;
        let summary = clean(&format!("{} {summary}", self.origin));
        sheet
            .write_string_with_format(TITLE_ROW, 0, name, &styles.title)?
            .write_string_with_format(SUMMARY_ROW, 0, summary, &styles.summary)?
            .set_row_height(SUMMARY_ROW, 24)?
            .set_screen_gridlines(false)
            .set_landscape()
            .set_paper_size(A4)
            .set_print_fit_to_pages(1, 0)
            .set_margins(0.4, 0.4, 0.5, 0.6, 0.3, 0.3)
            .set_footer("&L&A&RPage &P sur &N");

        let mut last_row = HEADER_ROW;
        for cells in rows {
            last_row += 1;
            for (column, cell) in (0..).zip(&cells) {
                styles.write(sheet, last_row, column, cell)?;
            }
        }
        if last_row == HEADER_ROW {
            return Ok(());
        }

        let first_row = HEADER_ROW + 1;
        for (index, column) in (0..).zip(columns) {
            sheet
                .write_string_with_format(HEADER_ROW, index, column.title, &styles.header)?
                .set_column_width(index, column.width)?;
            if column.bars {
                let bars = ConditionalFormatDataBar::new()
                    .set_minimum(ConditionalFormatType::Number, 0)
                    .set_fill_color(SKY_DEEP)
                    .set_solid_fill(true)
                    .set_border_off(true);
                sheet.add_conditional_format(first_row, index, last_row, index, &bars)?;
            }
        }
        let last_column = COLUMNS as u16 - 1;
        sheet
            .autofilter(HEADER_ROW, 0, last_row, last_column)?
            .set_freeze_panes(first_row, 1)?
            .set_repeat_rows(HEADER_ROW, HEADER_ROW)?
            // Un salaire « 38000 » est un texte : pas de triangle vert pour autant.
            .ignore_error_range(
                first_row,
                0,
                last_row,
                last_column,
                IgnoreError::NumberStoredAsText,
            )?;
        Ok(())
    }

    /// Termine le fichier.
    pub fn finish(mut self) -> Result<Vec<u8>, XlsxError> {
        links::without_marks(self.workbook.save_to_buffer()?)
    }
}

/// Vrai pour un texte qu'Excel prendrait pour une formule si on le retapait.
fn looks_like_formula(text: &str) -> bool {
    text.starts_with(['=', '+', '-', '@'])
}

/// Texte qu'Excel accepte : sans caractère de contrôle, et coupé s'il est trop
/// long pour une case.
fn clean(text: &str) -> String {
    let mut kept = String::with_capacity(text.len());
    let mut length = 0;
    for c in text.chars() {
        let c = if c == '\t' { ' ' } else { c };
        if c.is_control() && c != '\n' {
            continue;
        }
        length += c.len_utf16();
        if length >= TEXT_MAX {
            kept.push('…');
            break;
        }
        kept.push(c);
    }
    kept
}

/// « 25/12/2026 ».
fn french_date(date: Date) -> String {
    const DAY_FIRST: StaticFormatDescription = format_description!("[day]/[month]/[year]");
    date.format(DAY_FIRST)
        .expect("a date has a day, a month and a year")
}

/// Date telle qu'Excel la compte, ou `None` s'il ne la connaît pas : son
/// calendrier va de 1900 à 9999.
fn excel_date(date: Date) -> Option<ExcelDateTime> {
    let year = u16::try_from(date.year()).ok()?;
    ExcelDateTime::from_ymd(year, date.month().into(), date.day()).ok()
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use calamine::{Data, Reader, Xlsx};
    use time::macros::date;

    use super::*;

    const SHEET: &str = "Essai";

    /// Écrit une colonne de cases, puis relit le fichier avec un autre outil que
    /// celui qui l'a écrit.
    fn written(cells: Vec<Cell<'_>>) -> Xlsx<Cursor<Vec<u8>>> {
        let mut book = Book::new("Alex", date!(2026 - 12 - 25));
        let rows = cells.into_iter().map(|cell| [cell]);
        book.add_sheet(SHEET, "Bilan.", &[column("Titre", 20.0)], rows)
            .unwrap();
        Xlsx::new(Cursor::new(book.finish().unwrap())).unwrap()
    }

    /// Première case du tableau.
    fn first(cell: Cell<'_>) -> Data {
        let range = written(vec![cell]).worksheet_range(SHEET).unwrap();
        range.get_value((HEADER_ROW + 1, 0)).unwrap().clone()
    }

    #[test]
    fn a_text_never_becomes_a_formula() {
        let texts = [
            "=1+1",
            "+33 6 12 34 56 78",
            "-5 %",
            "@accueil",
            "=cmd|' /C calc'!A1",
        ];
        let mut file = written(texts.map(Cell::from).into());
        let range = file.worksheet_range(SHEET).unwrap();
        for (row, text) in (HEADER_ROW + 1..).zip(texts) {
            let cell = range.get_value((row, 0)).unwrap();
            assert_eq!(cell, &Data::String(text.to_owned()));
        }
        assert!(file.worksheet_formula(SHEET).unwrap().is_empty());
    }

    #[test]
    fn a_text_fits_in_a_cell() {
        let Data::String(cut) = first("é".repeat(40_000).into()) else {
            panic!("not a text");
        };
        assert_eq!(cut.chars().count(), TEXT_MAX);
        assert!(cut.ends_with('…'));
        // Les retours à la ligne restent, pas les caractères invisibles.
        assert_eq!(clean("Un\r\ndeux\u{0}\u{7}\ttrois"), "Un\ndeux trois");
        // Un émoji compte double pour Excel.
        assert!(clean(&"🌊".repeat(20_000)).encode_utf16().count() <= TEXT_MAX);
    }

    #[test]
    fn a_date_is_a_real_date() {
        let Data::DateTime(cell) = first(date!(2026 - 11 - 03).into()) else {
            panic!("not a date");
        };
        assert_eq!(cell.to_ymd_hms_milli(), (2026, 11, 3, 0, 0, 0, 0));
        // Excel ne connaît pas les dates d'avant 1900 : elles restent lisibles.
        let old = first(date!(1066 - 10 - 14).into());
        assert_eq!(old, Data::String("14/10/1066".into()));
    }

    #[test]
    fn links_keep_their_address() {
        let addresses = [
            "https://www.linkedin.com/jobs/view/d%C3%A9veloppeur-rust-42?ref=a%2Fb%3D#postuler",
            "https://example.com/?q=a%20b&tags%5B%5D=rust",
            "https://example.com/offre",
        ];
        let mut file = written(addresses.map(Cell::Link).into());
        let links = file.hyperlinks_by_sheet_name(SHEET).unwrap();
        let targets: Vec<String> = links
            .into_iter()
            .map(|link| match link.location {
                Some(place) => format!("{}#{place}", link.target.unwrap()),
                None => link.target.unwrap(),
            })
            .collect();
        assert_eq!(targets, addresses);
        let range = file.worksheet_range(SHEET).unwrap();
        let shown = range.get_value((HEADER_ROW + 1, 0)).unwrap();
        assert_eq!(shown, &Data::String("linkedin.com".into()));

        // Ce qu'Excel n'accepterait pas tel quel est encodé.
        let mut raw = written(vec![Cell::Link("https://example.com/é?tags[]=a|b")]);
        let links = raw.hyperlinks_by_sheet_name(SHEET).unwrap();
        assert_eq!(
            links[0].target.as_deref(),
            Some("https://example.com/%C3%A9?tags%5B%5D=a%7Cb")
        );

        assert_eq!(
            first(Cell::Link("ftp://example.com")),
            Data::String("ftp://example.com".into())
        );
    }

    #[test]
    fn a_sheet_without_rows_says_so_in_one_line() {
        let range = written(Vec::new()).worksheet_range(SHEET).unwrap();
        let lines: Vec<String> = range.rows().map(|row| row[0].to_string()).collect();
        assert_eq!(lines, [SHEET, "Préparé par Alex le 25/12/2026. Bilan."]);
    }
}
