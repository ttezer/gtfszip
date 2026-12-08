//! GTFS odaklı ZIP okuyucusu.
//!
//! Uygulama, proje planında üzerinde uzlaşılan kapsamı izleyecek.
#![forbid(unsafe_code)]

mod crc32;
mod deflate;
mod error;
mod gtfs;
mod index;
mod source;

pub use deflate::{DeflateDecoder, DeflateStatus, ProcessResult};
pub use error::{DeflateErrorKind, Error, ErrorKind, Result};
pub use gtfs::{
    DuplicateComparison, DuplicateComparisonLimits, DuplicateIncompleteReason, GtfsArchive,
    GtfsDuplicateGroup, GtfsEntry, GtfsNameDiagnostic, PathSafety,
};
pub use index::{
    index_source, ArchiveIndex, EntryDiagnostic, EntryInfo, EntryReader, EntryVerification,
    EntryVerificationStatus, IndexLimits, RangeKind, ReadRequest, StoredEntryReader, ZipArchive,
    ZipIndexParser,
};
pub use source::{FileSource, MemorySource, RandomAccessSource};
