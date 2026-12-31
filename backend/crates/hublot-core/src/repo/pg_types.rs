//! Lecture et écriture des énumérations du domaine dans PostgreSQL.
//!
//! Les énumérations sont stockées en `text` (avec une contrainte CHECK) : on
//! les encode donc comme des chaînes, et on les relit avec `FromStr`. Ces
//! implémentations vivent ici, et non dans `domain`, pour garder le domaine
//! indépendant de PostgreSQL (la future app desktop utilisera SQLite).

use sqlx::encode::IsNull;
use sqlx::error::BoxDynError;
use sqlx::postgres::{PgArgumentBuffer, PgHasArrayType, PgTypeInfo, PgValueRef};
use sqlx::{Decode, Encode, Postgres, Type};

use crate::domain::enums::{
    AiProviderKind, AnswerMode, ApplicationSource, ApplicationStatus, AssistantPage, AssistantRole,
    CertificationSource, CertificationStatus, ContractType, CriterionKey, EmailAlertStatus,
    ExperienceLevel, JobSite, Language, MessageKind, MockDifficulty, MockKind, MockStatus,
    NoteKind, NotificationKind, ProposalState, RealInterviewKind, RealInterviewOutcome,
    RemotePolicy, Situation, SkillStatus,
};

/// Implémente `Type`, `Encode`, `Decode` (et les tableaux) pour des
/// énumérations qui exposent `as_str()` et `FromStr`.
macro_rules! pg_text_enum {
    ($($name:ty),+ $(,)?) => {$(
        impl Type<Postgres> for $name {
            fn type_info() -> PgTypeInfo {
                <String as Type<Postgres>>::type_info()
            }

            fn compatible(ty: &PgTypeInfo) -> bool {
                <String as Type<Postgres>>::compatible(ty)
            }
        }

        impl PgHasArrayType for $name {
            fn array_type_info() -> PgTypeInfo {
                <String as PgHasArrayType>::array_type_info()
            }

            fn array_compatible(ty: &PgTypeInfo) -> bool {
                <String as PgHasArrayType>::array_compatible(ty)
            }
        }

        impl<'q> Encode<'q, Postgres> for $name {
            fn encode_by_ref(&self, buf: &mut PgArgumentBuffer) -> Result<IsNull, BoxDynError> {
                <&str as Encode<'q, Postgres>>::encode_by_ref(&self.as_str(), buf)
            }
        }

        impl<'r> Decode<'r, Postgres> for $name {
            fn decode(value: PgValueRef<'r>) -> Result<Self, BoxDynError> {
                let text = <&str as Decode<'r, Postgres>>::decode(value)?;
                Ok(text.parse()?)
            }
        }
    )+};
}

pg_text_enum!(
    Situation,
    ContractType,
    ExperienceLevel,
    ApplicationStatus,
    ApplicationSource,
    RemotePolicy,
    NoteKind,
    RealInterviewKind,
    RealInterviewOutcome,
    MockKind,
    MockDifficulty,
    MockStatus,
    AiProviderKind,
    Language,
    CriterionKey,
    AnswerMode,
    AssistantRole,
    AssistantPage,
    SkillStatus,
    CertificationSource,
    CertificationStatus,
    MessageKind,
    JobSite,
    NotificationKind,
    EmailAlertStatus,
    ProposalState,
);
