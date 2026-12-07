// Composites optional project artwork over the bundled Bedform splash.
// (c) 2026 Gage Sorrell. MIT License.

#include "BedformSplash.h"

#include "HAL/FileManager.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformSplash.h"
#include "IImageWrapperModule.h"
#include "ImageCore.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Guid.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "Modules/ModuleManager.h"

namespace BedformTheme
{
#if PLATFORM_WINDOWS
    namespace
    {
        FString FindProjectSplash()
        {
            const FString Base = FPaths::ProjectContentDir() / TEXT("Splash/EdSplash");
            for (const TCHAR* Extension : { TEXT(".png"), TEXT(".jpg"), TEXT(".bmp") })
            {
                const FString Path = Base + Extension;
                if (FPaths::FileExists(Path))
                {
                    return Path;
                }
            }
            return {};
        }

        bool ReadImage(IImageWrapperModule& Images, const FString& Path, FImage& Image)
        {
            TArray64<uint8> Bytes;
            return FFileHelper::LoadFileToArray(Bytes, *Path)
                && Images.DecompressImage(Bytes.GetData(), Bytes.Num(), Image)
                && Image.SizeX > 0 && Image.SizeY > 0;
        }

        FString ComposeSplash(const FString& Fallback, const FString& Artwork)
        {
            IImageWrapperModule* Images = FModuleManager::LoadModulePtr<IImageWrapperModule>("ImageWrapper");
            FImage Base;
            FImage Project;
            if (!Images || !ReadImage(*Images, Artwork, Project) || !ReadImage(*Images, Fallback, Base))
            {
                return {};
            }

            // Crop to the canvas aspect ratio before resizing so panoramic images do not inflate memory.
            FImage Pixels;
            Project.CopyTo(Pixels, ERawImageFormat::BGRA8, EGammaSpace::sRGB);
            const double Scale = FMath::Max(double(Base.SizeX) / Project.SizeX, double(Base.SizeY) / Project.SizeY);
            const int32 CropWidth = FMath::Clamp(FMath::RoundToInt(Base.SizeX / Scale), 1, Project.SizeX);
            const int32 CropHeight = FMath::Clamp(FMath::RoundToInt(Base.SizeY / Scale), 1, Project.SizeY);
            const int32 CropX = (Project.SizeX - CropWidth) / 2;
            const int32 CropY = (Project.SizeY - CropHeight) / 2;
            FImage Crop(CropWidth, CropHeight, ERawImageFormat::BGRA8);
            for (int32 Y = 0; Y < CropHeight; ++Y)
            {
                const int64 SourceRow = int64(Y + CropY) * Project.SizeX + CropX;
                FMemory::Memcpy(Crop.AsBGRA8().GetData() + int64(Y) * CropWidth,
                    Pixels.AsBGRA8().GetData() + SourceRow, CropWidth * sizeof(FColor));
            }

            FImage Resized;
            FImage Result;
            Crop.ResizeTo(Resized, Base.SizeX, Base.SizeY, ERawImageFormat::BGRA8, EGammaSpace::sRGB);
            Base.CopyTo(Result, ERawImageFormat::BGRA8, EGammaSpace::sRGB);
            for (int32 X = 0; X < Result.SizeX; ++X)
            {
                // Keep the logo clear. Leave the lower edge readable for Unreal's native progress text.
                const float Fade = FMath::SmoothStep(0.40f, 0.88f, float(X) / (Result.SizeX - 1));
                for (int32 Y = 0; Y < Result.SizeY; ++Y)
                {
                    const int64 Index = int64(Y) * Result.SizeX + X;
                    const FLinearColor Art(Resized.AsBGRA8()[Index]);
                    const FLinearColor Background(Result.AsBGRA8()[Index]);
                    const float Footer = 1.f - 0.72f * FMath::SmoothStep(0.78f, 1.f, float(Y) / (Result.SizeY - 1));
                    FLinearColor Mixed = FMath::Lerp(Background, Art * Footer, Fade * Art.A);
                    Mixed.A = 1.f;
                    Result.AsBGRA8()[Index] = Mixed.ToFColorSRGB();
                }
            }

            TArray64<uint8> Encoded;
            const FString Directory = FPaths::ConvertRelativePathToFull(
                FPaths::ProjectSavedDir() / TEXT("BedformTheme/Splash"));
            const FString Output = Directory / (FGuid::NewGuid().ToString(EGuidFormats::Digits) + TEXT(".png"));
            if (Images->CompressImage(Encoded, EImageFormat::PNG, Result)
                && IFileManager::Get().MakeDirectory(*Directory, true)
                && FFileHelper::SaveArrayToFile(Encoded, *Output))
            {
                return Output;
            }
            return {};
        }
    }
#endif

    void PrepareSplash(const FString& ResourceDirectory)
    {
#if PLATFORM_WINDOWS
        const IConsoleVariable* ShowSplash = IConsoleManager::Get().FindConsoleVariable(
            TEXT("WindowsApplication.ShowSplash"));
        if (IsRunningCommandlet()
            || FParse::Param(FCommandLine::Get(), TEXT("nosplash"))
            || FParse::Param(FCommandLine::Get(), TEXT("renderoffscreen"))
            || (ShowSplash && !ShowSplash->GetBool()))
        {
            return;
        }

        const FString Fallback = ResourceDirectory / TEXT("Splash/Fallback.png");
        if (!FPaths::FileExists(Fallback))
        {
            return;
        }

        const FString ProjectSplash = FindProjectSplash();
        const FString Composite = ProjectSplash.IsEmpty() ? FString() : ComposeSplash(Fallback, ProjectSplash);
        FPlatformSplash::SetCustomSplashImage(Composite.IsEmpty() ? *Fallback : *Composite);
#endif
    }
}
